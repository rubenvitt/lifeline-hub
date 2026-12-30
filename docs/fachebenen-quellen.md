# Fachebenen — externe Datenquellen (Lizenz, Attribution, Aktualisierung)

Die Lagekarte holt externe Lagedaten über den Backend-Aggregator
`GET /api/map/overlays/{quelle}`. Das Backend ruft die jeweilige Quelle ab,
normalisiert sie zu einer GeoJSON-`FeatureCollection` und liefert einen einheitlichen
Umschlag `{ quelle, status, attribution, stand, abgerufen, features }`.

**Zugang und Grenzen (LLH-2200).** Die Route verlangt wie der Karten-Proxy (LFH-1072) eine
Sitzung oder einen wirksamen Lagebild-Link (`KartenZugriff`), sonst **401**, bevor Cache oder
Quelle gefragt werden; dasselbe gilt für `GET /api/map/overlays/copernicus/images` und
`GET /api/map/config`. Abrufe je Ausschnitt (Energie-OSM, Copernicus, Copernicus-Bilderliste)
laufen prozessweit höchstens zu **vier** gleichzeitig (`MAX_GLEICHZEITIGE_BBOX_ABRUFE` in
`crates/lifeline-fachmodule/src/karte/mod.rs`); ist kein Platz frei, startet kein Abruf und die Ebene antwortet kalt sofort
`offline`, warm mit dem alten Stand. Der Cache hält höchstens **1 000** Ausschnitt-Einträge mit
zusammen **256 MiB** (`MAX_AUSSCHNITT_*` in `crates/lifeline-fachmodule/src/karte/cache.rs`), die ältesten fallen zuerst;
feste Schlüssel zählen nicht mit. Der Client der Fachebenen (auch Pegel, Wetter und
Katalog-Manifest) folgt **keiner Weiterleitung**: ein 30x gilt wie jeder andere Fehlschlag.
Eine neue Quelle, die umleitet, wird mit ihrer Ziel-URL eingetragen.

**`stand` und `abgerufen` sind zwei Aussagen (LFH-591).** `stand` ist der Datenstand der
**Quelle**, wo sie einen liefert: KRITIS das Extrakt-Datum, Energie den MaStR-Abzug,
Luftqualität den jüngsten Messzeitpunkt. `abgerufen` ist der Zeitpunkt (RFC 3339, UTC), zu dem
**das System** den ausgelieferten Stand bei der Quelle geholt hat. Das Feld steht bei `ok` und
`leer` und fehlt bei `offline`. Es reist im Cache-JSON mit: ein veralteter Stand behält seinen
Abrufzeitpunkt. Bei KRITIS ist es der letzte gelungene Abgleich mit dem Extrakt, auch ohne
neuen Extrakt; bei Energie der ältere der beiden Teile mit Stand.

**Offline-Verhalten (alle Quellen):** Ist eine Quelle nicht erreichbar (Timeout, DNS,
HTTP-Fehler), antwortet der Aggregator mit HTTP **200** und `status: "offline"` plus leerer
Collection — niemals mit einem 5xx-Fehler. Liegt ein Cache-Eintrag vor, wird er bis zum
Cache-Deckel von 48 h als `status: "ok"` weitergereicht (Stale-Serving). Im Frontend wird eine
Ebene mit `status: "offline"` ausgegraut/als „offline" markiert; `status: "leer"` zeigt „keine
Daten".

**Obergrenze der Warnebenen (LFH-662).** Für NINA und DWD endet das Stale-Serving nach **6 h**
(`WARN_OBERGRENZE` in `crates/lifeline-fachmodule/src/karte/quellen.rs`, dieselbe Grenze wie
`wetter::abruf::OBERGRENZE_WARNUNGEN_S`). Ein älterer Stand gilt als fehlend: Der Server ruft die
Quelle einmal blockierend ab und antwortet beim Scheitern `status: "offline"`, ohne `abgerufen`.
Ein sechs Stunden alter Warnstand ist für die Lage keine Aussage mehr. Unter der Grenze bleibt
alles wie oben, der Stand ist dann nach 15 bzw. 30 min als „veraltet“ gekennzeichnet. Die übrigen
Ebenen behalten das Stale-Serving bis 48 h.

**Gültigkeit der DWD-Warnungen (LFH-662).** Der Server entfernt bei **jeder Auslieferung**
Warnungen mit `EXPIRES ≤ jetzt`, auch aus einem Stand aus dem Cache. Der Cache hält den Rohstand.
Eine Warnung ohne oder mit unlesbarem `EXPIRES` bleibt stehen. Bleibt nichts übrig, ist die
Antwort `leer` und behält ihr `abgerufen`. Die Lagekarte filtert gehaltene Daten im Minutentakt
nach derselben Regel (`pages/lagekarte/dwdGueltigkeit.ts`). Warnungen, deren `ONSET` in der
Zukunft liegt, zeichnet sie als **angekündigt**: gestrichelte Kontur, schwächere Fläche, im
Inspector „angekündigt · ab <DTG>“. NINA liefert kein Ende und wird deshalb nicht gefiltert.

**Alter des Stands (LFH-591).** Die Zeile jeder zugeschalteten Ebene im Fachebenen-Panel
zeigt `abgerufen` als „Stand 1430“, an einem Vortag als „Stand 291430“. Überschreitet das Alter
die Schwelle der Ebene, steht davor „⧖ veraltet ·“ in der Achtung-Textfarbe. Das Wort ist der
zweite Kanal neben der Farbe. Das ist eine Marke am Status `ok`/`leer`, kein eigener Status:
Takt, Attribution und Ausgrauen bleiben unberührt, die Daten bleiben auf der Karte. Die
Einstufung altert im Minutentakt mit, auch ohne neuen Abruf. Fällt der eigene Server aus und die
Karte zeigt gehaltene Daten, steht der Stand neben „offline“. Der Inspector nennt denselben
Zeitpunkt als volle DTG („Ebene abgerufen …“) neben den Zeitangaben der Quelle am Objekt.

| Ebene | Server-TTL | Poll | veraltet nach | Begründung |
|---|---|---|---|---|
| NINA | 90 s | 30 s | 15 min | Warnungen: eine neue muss schnell sichtbar sein; ~10 ausgefallene Erneuerungen |
| DWD | 300 s | 60 s | 30 min | Warnungen wie NINA, gröberer Takt |
| PEGELONLINE | 300 s | 100 s | 60 min | Messwerte ~15 min, vier verpasst |
| Hochwasser | 300 s | 60 s | 60 min | Amtliche Meldeklasse, Anlass von LFH-591 |
| Autobahn | 600 s | 120 s | 60 min | Sechs Läufe verpasst; gilt auch für Verkehrsmeldungen (LLH-1637), ein Stau verschwindet aus der Antwort, sobald die Quelle ihn beendet |
| Lkw-Parkplätze (BAB) | 24 h | 30 min | 36 h | 1,5 × TTL wie Energie, unter dem Cache-Deckel von 48 h; Rastanlagen ändern sich selten |
| ODL | 600 s | 300 s | 3 h | Stundenwerte: zwei verpasst, plus Verzug der Quelle |
| Luftqualität | 900 s | 300 s | 4 h | Stundenwerte mit ~2 h Verzug; der Verzug zählt nicht als Veraltung |
| Energie | 24 h | — | 36 h | 1,5 × TTL, unter dem Cache-Deckel von 48 h |
| KRITIS | Import 168 h | — | 14 Tage | Zwei Importläufe im Vorgabe-Intervall verpasst |
| Copernicus | 1 800 s | 600 s | 120 min | Vier verpasste Erneuerungen; das Alter des Bildes zeigt die Aufnahmezeit, nicht diese Marke |
| Copernicus-Satellitenbilder | 1 800 s | 600 s | 120 min | Wie die Auswertung; das Alter jedes Bildes steht in der Ebenenzeile |
| Drohne (LLH-2106) | — (Arbeitsspeicher) | 5 s | 1 min | Der Adapter erneuert den Stand alle 5 s (`intervall_vorschlag_s`); eine Minute ohne neuen Stand ist ein altes Fluggerät. Einsatzroute `/api/incidents/{id}/map/drone`, ein Poll ohne Änderung kostet ein 304 |

Genau auf der Schwelle gilt ein Stand noch nicht als veraltet. Die Schwellen stehen als
`veraltetNachMin` in `frontend/src/pages/lagekarte/fachebenen.ts`. Sie liegen bis auf die Drohnenlage bei
mindestens 15 min und damit über jedem üblichen Uhrenversatz zwischen Server und Browser (die
Drohnenlage mit 1 min setzt Uhren voraus, die auf wenige Sekunden gehen); ein
Zeitpunkt in der Zukunft zählt als Alter 0. **KRITIS:** Das Import-Intervall ist konfigurierbar
(`--kritis-extrakt-intervall-stunden`), die Schwelle nicht. Wer das Intervall über 14 Tage
hebt, sieht KRITIS schon vor dem nächsten Lauf als veraltet.

**Takt unter der TTL (LFH-856).** Der Server erneuert einen abgelaufenen Stand erst, wenn ein
Abruf ihn anfragt, und gibt diesem Abruf noch den alten Stand (Stale-While-Revalidate); den
neuen holt erst der nächste Poll. Mit einem einzigen Client ist der gezeigte Stand deshalb bis
zu TTL + 2 × Poll alt. Bis LFH-856 galt Poll = TTL, also bis zur dreifachen TTL. Seit LFH-594
antwortet der Endpunkt bedingt, ein Poll ohne neuen Stand kostet ein 304 ohne Rumpf. Wie oft ein
200 mit voller Nutzlast kommt, bestimmt die TTL, nicht der Poll. Jede Ebene mit
Hintergrund-Takt pollt deshalb schneller als ihre TTL, begründet je Ebene am `pollMs` in
`frontend/src/pages/lagekarte/fachebenen.ts`. Ein Wächter in `fachebenen.test.ts` liest die TTL aus
`crates/lifeline-fachmodule/src/karte/quellen.rs` und wird rot, sobald ein Takt sie erreicht. KRITIS und Energie pollen
nicht, sie laden je Ausschnitt.

Messung am 03.10.2026 gegen die echten Quellen (Dev-Server, `curl` mit Cookie, `--compressed`):

| Ebene | Stand | 200 (Rumpf) | 304 (Kopf) | Server je Poll |
|---|---|---|---|---|
| NINA | 11 Warnungen | 10 265 B | 194 B | 0,2 ms |
| DWD | keine Warnung | 290 B | 194 B | < 0,1 ms |
| PEGELONLINE | 729 Pegel | 225 136 B | 194 B | 2,3 ms |
| Hochwasser | 2 062 Pegel | 406 320 B | 194 B | 5,8 ms |
| ODL | 1 676 Sonden | 583 542 B | 194 B | 8,6 ms |
| Luftqualität | 381 Stationen | 173 302 B | 194 B | 1,6 ms |
| Autobahn | 2 217 Meldungen | 1 704 054 B | 194 B | 8,9 ms |

Nachtrag 24.11.2026 (LLH-1637), gemessen als `curl`-Fächer mit 8 gleichzeitigen Abrufen gegen die
Quelle, nicht über den Dev-Server: Lage-Lauf mit vier Diensten 26 s (2 178 Baustellen, 316
Sperrungen, 9 Meldungen nachts, 0 Webcams; 7,3 MB roh). Parken-Lauf 7 s (1 800 Rastanlagen,
1,5 MB roh, normalisiert ≈ 0,78 MB).

Der Server komprimiert nicht, der Rumpf geht also roh über die Leitung. Ein 200 trägt 240 B
Kopf. „Server je Poll" heißt: Cache-JSON parsen, wieder serialisieren, SHA-256 bilden, im
Release-Build und ohne das Lesen aus SQLite. Das Hashen allein kostet davon unter 1,3 ms. Der
DWD-Rumpf wächst mit der Wetterlage.

Die Leitung wird entlastet, der Server nicht: jeder Poll rechnet weiter die ganze Antwort durch.
Mit allen sieben Ebenen und den Takten oben sind das je Client rund 15 ms Rechenzeit pro Minute,
bei 20 Clients 0,3 s pro Minute, also ein halbes Prozent eines Kerns. Ein zwischengespeicherter
ETag je Cache-Eintrag lohnt deshalb nicht. Bei DWD müsste er ohnehin je Auslieferung neu entstehen,
weil der Server abgelaufene Warnungen erst beim Ausliefern filtert.

Die Pflicht-Attribution aktiver, nicht-offline Fachebenen wird in der Karten-Attribution
(unten rechts) eingeblendet.

| Quelle (`quelle`) | Endpoint | Format / Geometrie | Lizenz | Pflicht-Attribution | Cache-TTL / Aktualisierung | Offline |
|---|---|---|---|---|---|---|
| **NINA / MoWaS** (`nina`) | `https://warnung.bund.de/api31/mowas/mapData.json` + je Warnung `…/warnings/{id}.geojson` | CAP-JSON-Liste + GeoJSON-Polygone (N+1, im Backend kombiniert) | **Auflage des BBK je Meldung: „nur inhaltlich unverändert und nicht zu gewerblichen Zwecken“**, keine Lizenz im engeren Sinn. Geprüft am 24.11.2026 (LLH-1203): **unbedenklich**, Begründung unter „Lizenz NINA / MoWaS“. Quellennennung Pflicht. **Vorgabe an; ein gewerblicher Betreiber schaltet die Ebene mit `--nina false` ab** (s. u., LLH-2104). Inoffizielle API (bund.dev), keine Stabilitätszusage. | `Quelle: Bundesamt für Bevölkerungsschutz und Katastrophenhilfe (BBK) / MoWaS` | 90 s; Obergrenze 6 h | leer + ausgegraut |
| **DWD** (`dwd`) | `https://maps.dwd.de/geoserver/dwd/ows` (WFS, `dwd:Warnungen_Gemeinden_vereinigt`, `outputFormat=application/json`, `EPSG:4326`) | GeoJSON-Polygone direkt | **CC BY 4.0 — offen, auch kommerziell und verändert**, Quellenvermerk Pflicht (bei veränderter Darstellung Zusatz „Datenbasis…"). Laut den rechtlichen Hinweisen des DWD gilt CC BY 4.0 für alle frei zugänglichen Geodaten und Geodatendienste (geprüft 24.11.2026, LLH-1203; vorher GeoNutzV). | `Datenbasis: Deutscher Wetterdienst` | 300 s; abgelaufene Warnungen (`EXPIRES ≤ jetzt`) entfernt der Server bei jeder Auslieferung, der Cache hält den Rohstand; Obergrenze 6 h | leer + ausgegraut |
| **PEGELONLINE** (`pegelonline`) | `https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations.json?includeCurrentMeasurement=true` | JSON → GeoJSON-Punkte (~640 Pegel, Wasserstand) | **DL-DE→Zero 2.0** (keine Attributionspflicht, Quellenangabe empfohlen). | `PEGELONLINE / WSV` | 300 s (Messwerte ~15 min) | leer + ausgegraut |
| **Hochwasser-Meldeklassen / LHP** (`hochwasser`) | `https://www.hochwasserzentralen.de/` (Startseite, nur für den `ki`-Token) + `POST …/webservices/get_lagepegel.php` (`ki=<token>&pegelname=1`) | JSON-Struct-of-Arrays (`PGNAME`/`PGNR`/`HW`/`UNK`/`LAT`/`LON`, ~2070 Pegel) → GeoJSON-Punkte mit Meldeklasse | **Urheberrecht bei den jeweils zuständigen Hochwasserzentralen bzw. Pegelbetreibern der Länder**; Portal betrieben von LfU Bayern / LUBW Baden-Württemberg. Inoffizielle API (bund.dev), keine Stabilitätszusage. | `Länderübergreifendes Hochwasserportal (LHP) — Urheberrecht bei den zuständigen Hochwasserzentralen bzw. Pegelbetreibern der Länder` | 300 s | leer + ausgegraut |
| **Strahlung / ODL (BfS)** (`odl`) | `https://www.imis.bfs.de/ogc/opendata/ows` (WFS 1.1.0, `opendata:odlinfo_odl_1h_latest`, `outputFormat=application/json`) | GeoJSON-Punkte direkt (~1 676 ortsfeste Sonden, EPSG:4326, Gamma-ODL-Stundenwert in µSv/h) → auf die gelesenen Felder normalisiert, mit Bewertungsstufe | **GeoNutzV bzw. Datenlizenz Deutschland – Namensnennung – 2.0 (dl-de/by-2-0)**, auch kommerziell; Auflage laut BfS-Nutzungsbedingungen: Daten „in sachlicher Art und Weise darzustellen". Kein Schlüssel, keine dokumentierte Abrufgrenze. | `Bundesamt für Strahlenschutz (BfS), dl-de/by-2-0` | 600 s (Quelle im Stundentakt) | leer + ausgegraut |
| **Autobahn-Lage / BAB** (`autobahn`) | `https://verkehr.autobahn.de/o/autobahn/` (Streckenliste) + je Strecke `…/services/{webcam,roadworks,closure,warning}` | JSON → GeoJSON-**Punkte** (rund 113 Strecken × 4 Dienste, im Backend aggregiert); Verkehrsmeldungen seit LLH-1637 | **Nicht belegt** (Befund 24.11.2026, s. Lizenz-Vorbehalt unten). Kein Schlüssel, keine Registrierung. | `Autobahn GmbH des Bundes` | 600 s (Erstbefüllung im Hintergrund, s. u.) | leer + ausgegraut |
| **Lkw-Parkplätze / BAB** (`autobahn_parken`, LLH-1637) | wie oben, je Strecke `…/services/parking_lorry` | JSON → GeoJSON-**Punkte** (~1 800 Rastanlagen mit Pkw-/Lkw-Stellplätzen und Ausstattung, keine Belegung) | **Nicht belegt**, wie `autobahn` | `Autobahn GmbH des Bundes` | 24 h (Erstbefüllung im Hintergrund, teilt die Einzelspur mit `autobahn`; ein Lauf zählt erst ab 90 % beantworteter Strecken) | leer + ausgegraut |
| **Luftqualität / UBA** (`luftqualitaet`) | `https://luftdaten.umweltbundesamt.de/api/air-data/v2/stations/json` + `…/airquality/json` (Acht-Stunden-Fenster, beide mit `lang=de&index=id`) | Zeilen-Arrays mit Spaltenliste in `indices` → GeoJSON-**Punkte** (~390 Messstationen mit Index) | **Lizenz-Vorbehalt, s. u.** — gängige Einordnung: Datenlizenz Deutschland – Namensnennung – 2.0 (dl-de/by-2-0). Kein Schlüssel, keine Registrierung. Inoffizielle API (bund.dev), keine Stabilitätszusage. | `Umweltbundesamt` | 900 s (Stundenwerte mit ~2 h Verzug) | leer + ausgegraut |
| **KRITIS / sensible Objekte** (`kritis`) | Deutschland-Extrakt `https://download.geofabrik.de/europe/germany-latest.osm.pbf` (Geofabrik, konfigurierbar), **kein Abruf je Anfrage** | OSM-PBF → eigener Bestand in `nachschlage-cache.db` (Nodes als Punkt, Ways/Relations als Bounding-Box-Mitte); Route liefert GeoJSON-Punkte je `bbox`, ab 5 000 Objekten Sammelpunkte | **ODbL** (OpenStreetMap), Attribution **zwingend**. | `© OpenStreetMap-Beitragende (ODbL)` | Import alle 168 h (`--kritis-extrakt-intervall-stunden`), Stand = `Last-Modified` des Extrakts | ohne Bestand leer + ausgegraut; ein vorhandener Bestand bleibt auch ohne Netz unbegrenzt gültig |
| **Energieanlagen** (`energie`, LFH-81) | OSM: `https://overpass-api.de/api/interpreter` (Mirror `overpass.kumi.systems`), `nwr[power=plant](bbox);out center tags;` · MaStR: `https://www.marktstammdatenregister.de/MaStR/Einheit/EinheitJson/GetErweiterteOeffentlicheEinheitStromerzeugung` (Filter: Nettonennleistung > 10 000 kW, Koordinate vorhanden, Status 35/37, `pageSize=2000`) | OSM-JSON + MaStR-JSON → GeoJSON-**Punkte**, je Anfrage über einen erweiterten Rand zusammengeführt und auf die `bbox` beschränkt | **ODbL** (OSM) · **Datenlizenz Deutschland – Namensnennung – 2.0** ([dl-de/by-2-0](https://www.govdata.de/dl-de/by-2-0)) für das [Marktstammdatenregister](https://www.marktstammdatenregister.de/MaStR) der Bundesnetzagentur | nur die beitragenden Teile, getrennt durch „ · “: `© OpenStreetMap-Beitragende (ODbL)` · `Marktstammdatenregister, Bundesnetzagentur – dl-de/by-2-0` | 24 h je Teil (OSM je gerundeter bbox, MaStR bundesweit ein Eintrag); kalter Abruf von der Anfrage gelöst, Wartefrist 10 s für beide Teile zusammen; `stand` = Zeitpunkt des MaStR-Abzugs | ein Teil fällt aus → der andere wird gezeigt; beide aus → leer + ausgegraut |
| **Copernicus EMS Rapid Mapping** (`copernicus`, LLH-1200) | Liste `https://rapidmapping.emergency.copernicus.eu/backend/dashboard-api/public-activations-info/?limit=500` · Details `…/dashboard-api/public-activations/?code=EMSRnnn` · Ebenen als GeoJSON unter `https://rapidmapping-viewer.s3.eu-west-1.amazonaws.com/…` · Altbestand vor 2023 (LLH-2022): Katalog `crates/lifeline-fachmodule/src/karte/copernicus_altbestand.json`, Vector Packages (ZIP) unter `https://cems-mapping-website.s3.eu-west-1.amazonaws.com/static/activations/…` | WKT (Gebiete) + GeoJSON in CRS84 (Flächen, Linien, Punkte) → einheitliche Features mit `art`, `klasse`, Herkunft und Aufnahmezeit, je Ausschnitt | **Frei mit Quellenangabe** (Copernicus-Datenpolitik der EU). Kein Schlüssel. Die Detail-Schnittstelle ist ein Pfad des Dashboard-Backends ohne Stabilitätszusage; öffentlich erst ab EMSR656 (März 2023); davor nur, was der Katalog führt. | `© European Union, Copernicus Emergency Management Service` | Antwort, Liste und laufende Aktivierungen 1 800 s, abgeschlossene Aktivierungen und Ebenen-Dateien und Vector Packages 24 h; kalter Abruf von der Anfrage gelöst, Wartefrist 10 s (der Client bricht nach 15 s ab); eine unvollständige Antwort geht hinaus, wird aber nicht gespeichert; `stand` = jüngste Aufnahme, ersatzweise Lieferung | ohne Liste oder ohne jede Details leer + ausgegraut; einzelne fehlende Ebene oder fehlendes Vector Package → Gebiet „unvollständig“, in der Ebenenzeile genannt |

## Hinweise zur Anbindung

- **Kalter Abruf: ein Abruf je Ebene (LLH-1683).** Fehlt ein Stand oder liegt ein Warnstand
  über der Obergrenze, holt die erste Anfrage die Quelle und wartet darauf. Jede weitere, die
  währenddessen kommt, antwortet sofort `offline` und bekommt den Stand beim nächsten Poll.
  Der Abruf läuft als eigene Task und schreibt den Cache auch dann, wenn die wartende Anfrage
  abbricht. Sonst teilten sich nach langem Uplink-Ausfall alle offenen Lagekarten die schmale
  Leitung, jeder Abruf risse die 8-s-Schranke des Clients, und der Cache füllte sich nie.
  Gilt für alle Ebenen über `liefere_mit_swr` (DWD, NINA, PEGELONLINE, ODL, Hochwasser,
  Luftqualität); Energie und Autobahn hatten den Riegel schon.
- **NINA abschalten (LLH-2104).** Die Auflage des BBK erlaubt MoWaS-Meldungen nur inhaltlich
  unverändert und nicht zu gewerblichen Zwecken. Hilfsorganisationen, Behörden und BOS betrifft
  das nicht; ein gewerblicher Betreiber (etwa ein privater Sanitätsdienst) startet den Server mit
  `--nina false` bzw. `LIFELINE_NINA=false`. **Vorgabe: an.** Abgeschaltet ruft die Instanz
  warnung.bund.de nie ab: `GET /api/map/overlays/nina` antwortet 404, bevor Cache oder Quelle
  gefragt werden, `GET /api/map/config` meldet `fachebenen_abgeschaltet: ["nina"]`, und die
  Lagekarte zeigt die Ebene gar nicht (nicht als offline). Eine gespeicherte Sichtbarkeit bleibt
  stehen und gilt wieder, sobald die Ebene eingeschaltet ist. Belegt durch
  `abgeschaltete_nina_ist_404_ohne_abruf` in `tests/karte.rs` (Attrappe zählt 0 Anfragen).
- **Ohne Internet (LLH-2680).** Mit `--internet false` bzw. `LIFELINE_INTERNET=false` gelten alle
  Ebenen aus dem Netz als abgeschaltet wie NINA oben (`FACHEBENEN_AUS_DEM_NETZ` in
  `karte/mod.rs`: DWD, PEGELONLINE, NINA, Hochwasser, Autobahn, Parken, Luftqualität, ODL,
  Energie, Copernicus). KRITIS bleibt, weil sie aus dem eigenen Extrakt-Bestand kommt; nur der
  Import ist dann aus. Belegt durch `ohne_internet_schaltet_die_fachebenen_aus_dem_netz_ab` in
  `tests/karte.rs`. Betrieb: `docs/betrieb/ohne-internet.md`.
- **NINA** ist die einzige Quelle mit einem zweistufigen Abruf (Übersichtsliste ohne
  Geometrie → Einzel-Geometrie je Warnung). Der Aggregator lädt die Geometrien parallel und
  toleriert einzelne fehlschlagende Geometrie-Abrufe (geloggt, übrige Warnungen bleiben).
- **KRITIS** und **Energie** sind die `bbox`-abhängigen Ebenen: Das Frontend meldet den
  Karten-Viewport (Parameter `bbox=west,sued,ost,nord`) nach Kartenbewegung (debounced), in
  jeder Zoomstufe. Fehlender/ungültiger `bbox` → HTTP 400. Die beiden gehen mit dem
  Ausschnitt verschieden um:
  - **KRITIS** fragt den eigenen Extrakt-Bestand, in jeder Zoomstufe und ohne Größengrenze
    (seit LFH-83; kein Cache je bbox nötig, kein Netzabruf). Details im Abschnitt „KRITIS aus
    dem OSM-Extrakt" unten.
  - **Energie** fragt Overpass weiter **live** je Ausschnitt und hat deshalb als einzige
    Ebene einen **Mindest-Zoom 10** (darunter keine Abfrage, Hinweis „näher heranzoomen")
    und eine **Größengrenze von 3° je Achse** (`karte::quellen::pruefe_energie_bbox`,
    größer → HTTP 400 „bbox zu groß — weiter hineinzoomen"; das Frontend prüft dieselbe
    Spanne vorab, `fitsEnergieAusschnitt` in `pages/lagekarte/fachebenen.ts`, und zeigt dann
    den Zoom-Hinweis statt eine Anfrage zu schicken). Bis LFH-83 stand eine 1°-Grenze in
    `Bbox::parse` und galt für beide Ebenen; bei Zoom 10 ist ein Grad aber rund 1456 px
    breit, auf einem 1920-px-Schirm lehnte das Backend den Ausschnitt deshalb ab und die
    Ebene stand leer. Der Ausschnitt selbst ist derselbe geteilte, gerasterte Viewport wie
    bei KRITIS (EIN Raster für beide bbox-Ebenen, LFH-81) — der Aggregator cacht Energie je
    gerundeter bbox (der MaStR-Anteil bundesweit in einem Eintrag, s. u.). Für den
    Overpass-Abruf gilt ein eigenes Timeout von 30 s (`OVERPASS_TIMEOUT`), weil die Abfrage
    intern mit `[timeout:25]` läuft und damit über dem globalen 8-s-Client-Timeout liegt.
- **Energie (LFH-81) ist hybrid**, weil keine der beiden Quellen allein trägt. Gemessen am
  21.09.2026: das Marktstammdatenregister veröffentlicht für konventionelle Großkraftwerke
  **keine Koordinaten** (über 50 MW: 0 von 202 Erdgas-, 0 von 100 Kohle-, 0 von 25
  Mineralöl-Einheiten georeferenziert), Speicher, Solar, Wasser und Wind dagegen fast
  vollständig. Umspannwerke führt MaStR gar nicht (sie stehen als `power=substation` in
  KRITIS). Deshalb liefert OSM `power=plant` die Standorte samt der konventionellen Anlagen,
  MaStR die amtlich registrierten Großanlagen ab 10 MW. **Solange die Herkunft eines Punktes
  nur `osm` ist, ist seine Leistung eine OSM-Angabe und nicht amtlich** — für Kohle-, Gas-
  und Ölkraftwerke ist das mangels MaStR-Koordinaten der Regelfall.
- **Rauschfilter Energie:** aus OSM zählen nur `power=plant`; konventionelle Anlagen (Kohle,
  Gas, Öl, Kern, Abfall) immer, alle anderen nur mit getaggter Leistung **ab** 10 MW
  (`plant:output:electricity`, tolerant gelesen: `690 MW`, `1.2 GW`, `12000 kW`; `yes` oder
  `~50` gelten als unbekannt). Eine erneuerbare OSM-Anlage ohne Leistung erscheint nur, wenn
  ihr eine MaStR-Einheit zugeordnet wird. Ein Pumpspeicherwerk (`plant:source=hydro` mit
  `plant:method=water-pumped-storage`) zählt als **Speicher**, weil MaStR es so führt —
  sonst stünde es neben seinen eigenen Turbinen (gemessen am PSW Happurg: fünf Punkte statt
  einem). Aus MaStR kommen nur Einheiten **über** 10 MW, mit
  Koordinate, „In Betrieb“ oder „Vorübergehend stillgelegt“ — gefiltert beim Upstream,
  gemessen 1.267 Einheiten in einem Abruf (~7 s, ~5 MB).
- **Zusammenführung Energie:** eine MaStR-Einheit geht an die **nächste** OSM-Anlage
  **gleicher** Anlagenart im Umkreis von 2 km (`ENERGIE_RADIUS_M`, Messprotokoll im
  Commit von LFH-81); mehrere Einheiten summieren ihre Leistung, geführt werden Nummer und
  Id der größten; `mastr_nummern` nennt die Nummern aller Einheiten (sortiert, mit Komma
  ohne Leerzeichen, sonst `null`). Der Punkt bleibt am OSM-Standort, die Herkunft wird
  `osm+mastr`. Übrige MaStR-Einheiten erscheinen als eigene Punkte (`mastr`). Der Inspector
  verlinkt die Einheit über
  `https://www.marktstammdatenregister.de/MaStR/Einheit/Detail/IndexOeffentlich/{mastr_id}`.
- **Rand des Ausschnitts Energie:** zusammengeführt wird nicht über die bbox, sondern über
  einen Rand darum — MaStR-Einheiten aus bbox + 2 × Radius, OSM-Anlagen aus bbox + 3 × Radius
  (die Overpass-Abfrage geht deshalb auf bbox + 6 km, der Cache-Schlüssel bleibt am
  gerundeten Original). Ausgegeben wird eine Anlage, wenn sie selbst oder eine ihr
  zugeordnete Einheit im Ausschnitt liegt; eine reine MaStR-Einheit, wenn sie darin liegt.
  Sonst entstand an der Kante ein eigener `mastr`-Punkt, und im Nachbarausschnitt kam
  dieselbe Anlage als `osm+mastr` hinzu — beim Verschieben der Karte doppelt. Ein
  zusammengeführter Punkt kann deshalb bis 2 km außerhalb der bbox stehen; er ist derselbe
  wie im Nachbarausschnitt.
- **Wartefrist Energie:** beide Teile werden bei kaltem Cache als eigene Task geholt, die
  Anfrage wartet zusammen höchstens 10 s (`ENERGIE_WARTE`) und antwortet mit dem, was da
  ist — das Frontend bricht nach 15 s ab, ein Warten auf den langsameren Teil ließ sonst die
  ganze Ebene offline wirken. Ein Teil, der die Frist reißt, wird in dieser Antwort nicht
  genannt, setzt aber keine Sperre; sein Abruf schreibt Cache bzw. Sperre danach zu Ende,
  auch wenn der Client inzwischen abgebrochen hat.
- **Der MaStR-JSON-Endpunkt ist inoffiziell** — öffentlich, aber nicht dokumentiert, ohne
  SLA und mit WAF davor. Der Filteroperator `gt` ist undokumentiert und arbeitet live
  numerisch; die Filterfeldnamen sind Anzeigenamen des Portals und können sich still ändern.
  Eine Antwort ohne `Data`-Liste oder ohne eine einzige Einheit gilt deshalb als
  **Fehlschlag**, nicht als Leerstand. Nach einem Fehlschlag ruht der Abruf fünf Minuten
  (`ENERGIE_MASTR_ABKUEHLUNG`), damit ein gestörtes Portal nicht jedes Verschieben der Karte
  bis zur Wartefrist aufhält und nicht jede Anfrage einen neuen Abzug startet; gesetzt wird
  sie nur von einem echten Fehlschlag, nicht von einer gerissenen Wartefrist; der letzte gute Stand wird über SWR weiter ausgeliefert (Cache-Aufbewahrung
  2 Tage), danach zeigt die Ebene nur den OSM-Anteil und die Quellennennung nennt nur noch
  OSM. **Ausweichweg**, falls der Endpunkt wegfällt: der
  [MaStR-Gesamtexport](https://www.marktstammdatenregister.de/MaStR/Datendownload) (XML, rund
  3 GB) oder der SOAP-Webdienst (Registrierung nötig).
- **LHP (`hochwasser`)** ist die zweite zweistufige Quelle — anders als NINA holt Stufe 1
  aber keine Daten, sondern einen **Sitzungs-Token**: die Webservices des Portals antworten
  nur mit einem gültigen, serverseitig ausgegebenen `ki`. Gemessen am 20.09.2026: ohne
  Parameter, mit erfundener Zahl oder mit dem Token eines anderen Aufrufs liefert
  `get_lagepegel.php` **HTTP 200 mit leerem Rumpf**, mit dem frisch aus der Startseite
  gelesenen Token ~138 KB. Der Token wird deshalb aus `addLagePegel(<ziffern>)` im
  Seitenquelltext gelesen (`karte::quellen::extrahiere_ki`) und steckt im selben
  Cache-Zyklus wie die Daten — zwei Zugriffe je Aktualisierung (TTL 300 s), nicht zwei je
  Nutzeranfrage. Bricht die Marke weg (Portalumbau), wird das geloggt und die Ebene geht
  auf `offline`; einen 5xx gibt es auch dann nicht.
- **Die Meldeklassen** stammen aus der Klassenlehre des Portals selbst
  (`js/lage-basics.js`, Kopfkommentar von `getColorLagePegel`): `-1` keine Daten/veraltet ·
  `0` kein Hochwasser · `1` kleines · `2` mittleres · `3` großes · `4` sehr großes
  Hochwasser. Das Flag `UNK = 1` kennzeichnet Pegel ohne Meldeklassen. Die Wire-Wörter der
  normalisierten `klasse` sind auf beiden Seiten gepinnt
  (`karte::normalisierung::hochwasser_tests` ↔ `pages/lagekarte/hochwasserStil.test.ts`);
  im OpenAPI-Schema stehen sie nicht, weil Fachebenen-Properties `HashMap<String, Value>`
  sind und ein registriertes Enum dort eine Waise wäre.
- **ODL (`odl`)** holt das ganze Messnetz mit **einem** WFS-Abruf. Gemessen am
  21.09.2026: HTTP 200, ~890 KB, ~1,1 s, 1 676 Sonden — davon 1 584 „in Betrieb" mit Wert,
  81 „defekt" und 11 „Testbetrieb", beide **ohne** Messwert und ohne Messende. Normalisiert
  (Kennung, Name, Wert, Einheit, Messende, Betriebsstatus, Stufe) bleiben ~358 KB (~36 KB
  gzip); eine bbox- oder Zoombegrenzung, wie sie KRITIS bis LFH-83 hatte, ist damit nicht nötig. Sonden ohne
  Messwert bleiben auf der Karte (Stufe `keine_messung`): eine ausgefallene Sonde ist in
  einer CBRN-Lage eine Lücke im Lagebild, die man sehen muss. Rund 70 Sonden standen zum
  Messzeitpunkt drei Stunden hinter dem aktuellen Stundenwert; das Messende steht deshalb
  im Detailpanel, eine eigene Stufe „veraltet" gibt es nicht. Eine Antwort **ohne
  `features`-Liste** (GeoServer-Fehlerbericht mit HTTP 200) gilt als Fehlschlag, nicht als
  „leer": die Ebene geht auf `offline`, ein vorhandener Stand bleibt stehen
  (`karte::quellen::odl_antwort`). Die Nachbar-Layer `odl_brutto_1h` und `odlinfo_sitelist`
  sind auf der BfS-Schnittstellenseite nicht dokumentiert und liefen im Test über 120 s —
  verwendet wird ausschließlich der dokumentierte Layer.
  Gestuft wird nur unter der Einheit `µSv/h`; meldete die Quelle eine andere, bleibt der
  Wert sichtbar und die Stufe ist `keine_messung` (sonst stünde nach einer Umstellung auf
  nSv/h das ganze Netz auf „stark erhöht"). Der Server liefert gzip (81 KB statt 890 KB),
  der Fachebenen-Client handelt es noch nicht aus — bei 8-s-Gesamtschranke kann der
  Kaltstart über eine schwache Mobilfunkverbindung `offline` ergeben (**LFH-599**).
- **Die ODL-Stufen sind eine Einteilung des Lifeline Hub, KEIN Schwellenwert des BfS.** Das
  BfS veröffentlicht keinen absoluten Wert für „erhöht". Es nennt 0,05–0,2 µSv/h als
  natürlichen Bereich in Deutschland, kurzzeitige Erhöhungen durch Regen „bis etwa einen
  Faktor 3" und einen Anlass zur Besorgnis erst bei längerer signifikanter Erhöhung „bzw.
  wenn die Erhöhung über einen Faktor 3 hinausgeht" — **standortbezogen** gemeint
  ([ODL-Info, Messwertinterpretation](https://odlinfo.bfs.de/ODL/DE/themen/wie-wird-gemessen/interpretation/interpretation.html)).
  Die Ebene bewertet deshalb **zweistufig** — beide Einteilungen sind Projekt-Entscheidungen
  (21.09.2026, LFH-78 und LFH-598):

  **Standortbezogen, sobald ein Grundpegel vorliegt (LFH-598).** Stufe nach dem Faktor
  Stundenwert ÷ Grundpegel der Sonde; die Grenze gehört zur unteren Stufe.

  | Stufe (`stufe`) | Faktor | Rolle | Wort |
  |---|---|---|---|
  | `normal` | ≤ 1,5 × | normal | unauffällig |
  | `erhoeht` | > 1,5 × bis ≤ 3 × | achtung | erhöht |
  | `stark_erhoeht` | > 3 × | alarm | stark erhöht |

  3 × ist der Faktor des BfS, hier so gemeint wie dort — standortbezogen. 1,5 × liegt über
  der normalen Streuung: in einer ruhigen Woche (Stichprobe 21.09.2026, 42 559 Werte) stand
  ein Wert bei 0,05 % der Fälle auf ≥ 1,5 × des Medians seiner Sonde, bei zwei Werten auf
  ≥ 2 ×. Regen fängt die Schwelle ein; das ist `achtung`, kein Alarm.

  **Absolut, solange keiner vorliegt (LFH-78)** — beim ersten Start, für Sonden mit zu
  wenig Historie und für Sonden in fremder Einheit:

  | Stufe (`stufe`) | Messwert | Rolle | Wort |
  |---|---|---|---|
  | `keine_messung` | kein Wert | neutral | keine Messung |
  | `normal` | ≤ 0,2 µSv/h | normal | unauffällig |
  | `erhoeht` | > 0,2 bis ≤ 0,6 µSv/h | achtung | erhöht |
  | `stark_erhoeht` | > 0,6 µSv/h (3 × Obergrenze) | alarm | stark erhöht |

  Die **Wörter nennen keinen Maßstab**, weil sie für beide Einteilungen stimmen müssen — eine
  Sonde mit 0,19 µSv/h und Faktor 3,2 liegt im natürlichen Bereich und ist trotzdem stark
  erhöht. Welche Einteilung gilt, trägt jedes Feature als `bewertung` (`standort` /
  `absolut`), bei `standort` mit `grundpegel`, `faktor` und `grundpegel_stand`; das
  Detailpanel nennt je Sonde den Maßstab und dass er keine BfS-Schwelle ist.

  **Woher der Grundpegel kommt.** Die frühere Aussage an dieser Stelle — ein Grundpegel sei
  nur über 1 676 Einzelabrufe zu haben — gilt für den Layer `odlinfo_timeseries_odl_24h`
  (eine Sonde je Abruf, `viewparams=kenn:…`). Der Nachbar-Layer
  **`opendata:odlinfo_timeseries_odl_1h`** hält dagegen die Stundenwerte **aller** Sonden der
  letzten sieben Tage (gemessen 21.09.2026: 263 687 Werte, ältester 167 h zurück) und nimmt
  einen `CQL_FILTER`. Einmal täglich holt das Backend damit eine Stichprobe von bis zu 28
  Zeitpunkten im 6-h-Raster in **einem** Abruf (gemessen ~8,6 MB, ~10 s, 1 585 Sonden) und
  bildet je Sonde das **untere Quartil** — ab **20** Werten, sonst bleibt die Sonde absolut.
  Das Quartil statt des Medians, weil es in einer mehrtägigen Lage später mitwandert (über
  fünf statt gut vier Tage), ohne Lage aber gemessen innerhalb von 1,5 % des Medians liegt.
  Eine **Sperrklinke** verwirft zusätzlich jede Neuberechnung, die den gespeicherten Pegel
  einer Sonde um 1,5 × oder mehr anheben würde; der alte Pegel bleibt samt Stand stehen —
  höchstens 14 Tage, danach wandert der Maßstab mit (sonst stünde etwa eine getauschte,
  empfindlichere Sonde für immer auf „erhöht"). Ein schleichender Anstieg knapp unter 1,5 ×
  je Tag kommt durch; das Quartil bremst ihn nur. Der Eintrag ist vom Prune des Caches
  (2 Tage) **ausgenommen**, damit eine länger gestörte Zeitreihe ihn nicht wegräumt.
  Der Abruf läuft **nur im Hintergrund** (angestossen vom ODL-Abruf, TTL 24 h, eigene
  90-s-Schranke, eine Stunde Abkühlung nach Fehlschlag) und hält die Ebene nie auf; eine
  unbrauchbare, leere oder nur für weniger als die Hälfte der bekannten Sonden gefüllte
  Antwort schreibt nichts (`karte::odl_grundpegel::neue_karte`).
  Abgelegt wird er im Fachebenen-Cache unter `odl:grundpegel`, bewertet wird bei Auslieferung
  (`karte::odl_grundpegel::bewerte`). Niederschlag rechnet die Ebene nicht heraus; der BfS
  führt dafür `odlinfo_timeseries_precipitation_15min`.
  Stufen- und Grundlagenwörter stehen in keinem OpenAPI-Schema und sind beidseitig gepinnt
  (`karte::normalisierung::odl_tests`, `karte::odl_grundpegel::tests` ↔
  `theme/statusFarben.test.ts`, `pages/lagekarte/odlStil.test.ts`).
- **Geltungsbereich ODL:** ausschließlich die ortsfesten Sonden des BfS-Messnetzes mit ihren
  Stundenwerten. Messungen von Messtrupps, Messfahrzeugen oder Hubschraubern im Einsatz sind
  **nicht** enthalten — die Zeile steht sichtbar unter dem Ebenen-Label.
- **Autobahn** ist die einzige Quelle mit einem **Fächer-Abruf**: die Streckenliste liefert die
  Autobahnen, danach werden je Strecke drei Dienste geholt (334 Abrufe, 8 gleichzeitig,
  Einzelfehler toleriert wie bei NINA). Gemessen am 20.09.2026: ein voller Lauf dauert ~25 s
  und liefert ~1,3 MB / ~2200 Punkte; bei 16 gleichzeitigen Abrufen drosselt die Quelle
  (30 statt 2 Fehlschläge), deshalb bleibt die Parallelität bei 8.
- **Autobahn ist auch die einzige Quelle, deren Lauf an KEINEM Request hängt** — und das ist
  keine Feinheit, sondern die Bedingung dafür, dass die Ebene überhaupt funktioniert. Ein
  blockierender 25-s-Lauf liefe in **zwei** Schranken, die beide vorher feuern: `apiGet`
  bricht im Frontend nach 15 s ab (`api/client.ts`), und `zulassung::REQUEST_BUDGET` kappt
  den Handler nach 60 s mit einem 503. Die Schranke in `zulassung.rs` trägt sogar die
  Begründung, die Routen mit ausgehendem Aufruf hätten „deutlich kürzere" eigene Timeouts und
  feuerten „immer zuerst" — ein blockierender Fächer bricht genau diese Zusage. Deshalb
  benutzt `fetch_autobahn` **nicht** `liefere_mit_swr`: bei kaltem Cache antwortet es sofort
  mit `offline` und füllt im Hintergrund.
  Praktisch heißt das: das erste Einschalten nach einem Backend-Start zeigt rund eine halbe
  Minute lang „offline", dann stehen die Daten. Das Frontend pollt währenddessen kurz
  getaktet (`aufwaermPollMs`, 20 s statt 120 s) — ohne das sähe der Bediener zwei Minuten
  lang nichts, obwohl die Daten längst da sind. **Die Aufwärmphase meldet also `offline`,
  obwohl die Quelle gerade geladen wird**; ein eigener Zwischenzustand dafür wäre eine
  Erweiterung des Fachebenen-Vertrags und ist bewusst nicht gebaut.
- **Nach einem gescheiterten Lauf ruht die Ebene fünf Minuten** (`AUTOBAHN_ABKUEHLUNG`).
  Ohne diese Sperre trommelte gerade der Aufwärmtakt eine ohnehin gestörte Quelle im
  Halbminutentakt mit je 333 Abrufen. Der Poll bleibt, er kostet dann eine winzige
  Leer-Antwort aus dem Backend statt eines Fächers. **Als Fehlschlag zählen zwei Türen, nicht
  eine:** die Quelle antwortet nicht (oder zu löchrig), **und** der Cache lässt sich nicht
  beschreiben (SQLite busy, Platte voll, read-only). Die zweite ist leicht zu übersehen, weil
  der Lauf selbst geglückt ist — sein Ergebnis IST aber der Cache-Eintrag, und ohne ihn
  beginnt derselbe Kreislauf. `cache::setze` meldet einen Schreibfehler deshalb zurück,
  statt ihn nur zu loggen; die übrigen Ebenen dürfen ihn weiter ignorieren, weil sie
  ihre Antwort im selben Request weiterreichen.
- **Geltungsbereich Autobahn:** ausschließlich Bundesautobahnen. Das steht als sichtbare Zeile
  unter dem Ebenen-Label in der Lagekarten-Leiste (nicht als Tooltip — ein Führungs-Tablet
  hat kein Hovern). Innerorts-, Kreis- und Landstraßensperrungen deckt die Quelle **nicht** ab;
  die Ebene ist Anfahrts-/Logistik-Hilfe und Lageaufklärung an der BAB, kein Sperrungs-Layer.
- **Autobahn — gemessene Eigenheiten der Quelle** (20.09.2026, Stand der Umsetzung):
  * Die Streckenliste führt `"A60 "` mit Leerzeichen **und** `"A60"`; der Abruf auf die
    Variante mit Leerzeichen liefert 0 Einträge. Der Adapter trimmt und entdoppelt deshalb,
    und lässt nur alphanumerische Namen durch (der Wert landet in einem URL-Pfad).
  * `isBlocked` stand über **alle** 1950 laufenden Baustellen und Sperrungen auf `"false"` —
    das Feld wird bewusst nicht übernommen.
  * Noch nicht begonnene Maßnahmen (`future: true`, rund 40 %) fallen weg.
  * **Der Webcam-Dienst ist derzeit leer.** Über alle Strecken geprüft: `…/services/webcam`
    antwortet mit HTTP 200 und `{"webcam":[]}`. Die Kategorie ist vollständig gebaut (Bild-URL,
    Livebild-Link, Betreiber, Standbild-Vorschau im Detailpanel) und trägt, sobald die Quelle
    wieder liefert; im Moment zeigt die Ebene faktisch Baustellen und Sperrungen. Wer den
    Befund nachprüfen will, ruft den Dienst für eine beliebige Strecke ab. Prüfungen:
    - 20.09.2026: 111 von 111 Strecken leer (LFH-80).
    - 30.09.2026: 113 von 113 Strecken leer, jede mit HTTP 200 (LFH-596). Gegenprobe im
      selben Lauf: `…/A1/services/roadworks` lieferte 236 Einträge, die Quelle selbst lief
      also. Die Streckenliste schwankt (am selben Tag einmal 114, einmal 113 Einträge).
    - 03.10.2026: 109 von 109 Strecken leer, jede mit HTTP 200 und `{"webcam":[]}`, seriell
      abgefragt (LFH-857). Die Streckenliste hatte roh 110 Einträge, darunter wieder `"A60 "`.
      Gegenprobe im selben Lauf: `…/A1/services/roadworks` lieferte 237 Einträge.

    Weil nie echte Webcam-Daten ankamen, ist der Weg bis zur Karte nur gegen die Spec
    belegt, nicht gegen die Quelle. Das betrifft auch `coordinate`, das im Spec-Beispiel als
    String steht (`autobahn_zahl` nimmt Zahl und String). Am 08.10.2026 ist der Dienst als
    nicht verfügbar abgeschlossen worden; eine weitere Prüfung ist nicht vorgesehen.
  * Das **Webcam-Standbild lädt der Browser direkt beim Betreiber** (die Quelle liefert nur
    die URL, nicht das Bild) — anders als alle übrigen Fachebenen-Daten läuft es also NICHT
    über den Backend-Proxy. Ohne Internet am Gerät lädt es nicht; das Detailpanel blendet
    das Bild dann aus und nennt den Grund, statt ein kaputtes Bildsymbol stehen zu lassen.
- **Lizenz NINA / MoWaS (LLH-1203, geprüft 24.11.2026 an den Primärquellen):**
  * **Wortlaut.** Unter jeder MoWaS-Meldung im RSS-Feed (`/api31/mowas/rss/{ARS}.rss`) steht:
    „Diese Warnmeldung stammt aus dem Modularen Warnsystem (MoWaS) des Bundesamtes für
    Bevölkerungsschutz und Katastrophenhilfe. Sie darf nur inhaltlich unverändert und nicht zu
    gewerblichen Zwecken verwendet werden. Um die Authentizität der Warnmeldung zu überprüfen
    gehen Sie auf https://warnung.bund.de.“ Die JSON-Endpunkte, die der Adapter abruft
    (`mapData.json`, `warnings/{id}.geojson`), tragen den Satz nicht. Es sind dieselben
    Meldungen, deshalb gilt die Auflage auch für sie. Eine Lizenz im engeren Sinn gibt es nicht:
    Die OpenAPI-Beschreibung (bundesAPI) hat weder `license` noch `termsOfService` und führt den
    Satz nur im RSS-Beispiel. Das Impressum des BBK regelt die Texte seiner Website, nicht die
    Warnmeldungen.
  * **Geltung.** Die Auflage nennt ausdrücklich MoWaS. Die übrigen Quellen in NINA (DWD, LHP,
    Polizei) betrifft sie nicht, und der Adapter holt sie auch nicht über NINA: DWD und LHP
    kommen direkt vom Anbieter (eigene Zeilen oben), Polizeimeldungen werden nicht genutzt.
  * **„Inhaltlich unverändert“: erfüllt.** Die Umrechnung in GeoJSON ändert nur das Format.
    Titel, Schwere, Dringlichkeit, Meldungstyp, Beginn und Warnpolygon gehen wörtlich durch.
    Nichts wird umformuliert, zusammengefasst oder neu bewertet. Dass Beschreibung und
    Handlungsanweisung fehlen, macht die Ebene zu einem Auszug, nicht zu einer veränderten
    Meldung.
  * **„Nicht zu gewerblichen Zwecken“: erfüllt.** Die Daten ruft die betreibende Stelle ab
    (Hilfsorganisation, Behörde, BOS) und nutzt sie für die Gefahrenabwehr im Einsatz, also
    nicht gewerblich. Lifeline Hub selbst gibt die Meldungen nicht weiter: Jede Instanz holt sie
    selbst bei warnung.bund.de, und die Software enthält keine Meldungen.
  * **Folgeaufgaben:** Link zur Vollmeldung auf warnung.bund.de im Inspector (LLH-2103:
    Authentizität, Handlungsanweisung). Die Abschaltung je Instanz für einen gewerblichen
    Betreiber steht seit LLH-2104 bereit (`--nina false`, Abschnitt „NINA abschalten“ oben).
- **Lizenz-Vorbehalt Autobahn: nicht belegt** (Befund 24.11.2026, LLH-1637). Die frühere
  Einordnung als dl-de/by-2-0 hatte keine Quelle und ist gestrichen.
  * Die API-Antwort trägt keinen Lizenz- oder Copyright-Kopf.
  * bundesAPI (`github.com/bundesAPI/autobahn-api`): kein Lizenzvermerk im README, keine
    LICENSE-Datei, `openapi.yaml` 1.0.1 ohne `license`; Kontakt ist die Autobahn GmbH.
  * autobahn.de: das Impressum nennt den Herausgeber, aber weder Nutzungsbedingungen noch Lizenz;
    `/nutzungsbedingungen` und `/open-data` antworten mit 404.
  * Mobilithek: das einzige Angebot der Autobahn GmbH (Arbeitsstellen längerer Dauer) steht unter
    einer eingeschränkten Lizenz für Stellen mit berechtigtem Interesse. Das gilt nicht für die
    App-API, zeigt aber, dass die GmbH ihre Daten nicht pauschal offen lizenziert.
  * Ein Teil der Verkehrsmeldungen stammt von **INRIX**, einem kommerziellen Datenanbieter
    (`source: inrix`, am 24.11. 3 von 8). Das Feld wird nicht übernommen. Webcam-Bilder liegen bei
    Drittbetreibern und werden nur verlinkt, nie zwischengespeichert.
  * Eine schriftliche Anfrage an die Autobahn GmbH (kontakt@autobahn.de) ist vorbereitet
    (Entwurf im Anhang des Design-Docs zu LLH-1637): Lizenz, Vermerk für INRIX, Einsatz in einer
    entgeltlichen Anwendung, Abrufgrenze. Bis zur Antwort wird die Attribution
    `Autobahn GmbH des Bundes` an beiden Ebenen immer mitgeführt.
- **Autobahn — Verkehrsmeldungen** (`warning`, LLH-1637): `abnormalTrafficType` fehlte am
  24.11.2026 bei 5 von 8 Meldungen; bekannt sind `QUEUING_TRAFFIC` (Stau), `SLOW_TRAFFIC`
  (zähfließend), `STATIONARY_TRAFFIC` (Stillstand), andere Werte fallen weg, der Titel trägt
  die Meldung dann allein. `delayTimeValue` kommt als String in Minuten; `0` wird nicht gezeigt.
- **Lkw-Parkplätze** (`parking_lorry`, LLH-1637): die Stellplätze stehen nur als Text in
  `description` (`PKW Stellplätze: 18`), die Ausstattung in `lorryParkingFeatureIcons`. Eine
  Belegung liefert die Quelle nicht; die Geltungszeile sagt das sichtbar. Ladesäulen
  (`electric_charging_station`) sind bewusst nicht angebunden.
- **Luftqualität (UBA)** zeigt **Messpunkte, keine Fläche.** Die Ebene sagt, was an den
  Stationen des Luftmessnetzes gemessen wurde — nicht, wie die Luft zwischen ihnen oder am
  Einsatzort ist. Das steht als sichtbare Geltungszeile unter dem Ebenen-Label; eine
  Interpolation oder Ausbreitungsrechnung ist bewusst nicht gebaut, sie behauptete eine
  Messung, die es nicht gibt. Die Ebene ist Lageaufklärung (steigt die Belastung an den
  Stationen im Umfeld?), kein Ersatz für eigene Messtrupps.
- **Luftqualität — gemessene Eigenheiten der Quelle** (21.09.2026, alle per Abruf belegt):
  * **Host:** der in bundesAPI dokumentierte `https://www.umweltbundesamt.de/api/air_data/v2`
    antwortet mit **301** auf `https://luftdaten.umweltbundesamt.de/api/air-data/v2`
    (Bindestrich statt Unterstrich). Der Adapter spricht den finalen Host direkt an.
  * **Der Indexabruf treibt, nicht die Stationsliste:** `/stations` führt 2400 Stationen
    (1175 ohne Enddatum), `/airquality` liefert in einem einzigen Abruf den Index für ~390.
    Gezeichnet werden nur Stationen mit Index; die Liste liefert Koordinaten und Stammdaten.
    Zwei Abrufe je Aktualisierung (~560 KB + ~210 KB), scheitert einer, gilt der Lauf als
    gescheitert und der letzte gute Cache-Stand bleibt.
  * **Zeit ist MEZ ohne Sommerzeit.** `indices` sagt wörtlich `date start (CET)`; ein Abruf um
    11:39 MESZ lieferte als jüngste Stunde den Start 08:00. Umgerechnet wird deshalb mit festem
    `+01:00`, nicht mit `Europe/Berlin` (sonst läge jeder Sommerwert eine Stunde daneben). Das
    Ende der letzten Tagesstunde heißt in der Quelle `…-20 24:00:00` und wird zu 00:00 des
    Folgetags. Der Messzeitpunkt einer Station ist das **Ende** ihrer Messstunde.
  * **Verzug:** die jüngste Stunde endet ~1,5–2,5 h vor dem Abruf, einzelne Stationen hängen
    eine weitere Stunde zurück. Deshalb das Acht-Stunden-Fenster und TTL 900 s statt 3600 s
    (eine Stunde TTL legte eine weitere Stunde auf den Verzug). Weil das Fenster mit der
    laufenden, also noch leeren Stunde endet, bleiben davon rund fünf Stunden Daten — Reserve für
    Nachzügler und einen Importausfall der Quelle von etwa vier Stunden. Der Inspector zeigt den
    Messzeitpunkt immer — ein Wert ohne Zeit läse sich als „jetzt".
  * **Das `request.index`-Echo ist unzuverlässig:** bei tagesübergreifenden Fenstern meldet es
    `code`, auch mit explizitem `index=id`, während die Schlüssel numerische IDs bleiben. Der
    Adapter löst deshalb über ID **und** Stationscode auf — eine reine ID-Auflösung bliebe bei
    einem echten Umschalten still leer.
  * **Indexskala 0–4, 0 = „sehr gut".** Gegen die UBA-Klassengrenzen geprüft (NO₂ 0–20 → 0,
    21–40 → 1, 41–54 → 2; O₃ 0–60 → 0, 61–90 → 1). Wire-Wörter der normalisierten `klasse`:
    `sehr_gut`/`gut`/`maessig`/`schlecht`/`sehr_schlecht`/`keine_daten`, gepinnt in
    `karte::luftqualitaet::tests` ↔ `theme/statusFarben.test.ts`.
  * **„Unvollständig" bei gut der Hälfte:** 209 von 388 Stundenwerten tragen die Kennzeichnung
    der Quelle, dass der Index aus weniger Komponenten gebildet ist. Die Ebene zeigt das als
    Wort im Inspector, nicht als Farbe und nicht als Filter — es bleibt die amtliche Einstufung.
  * **Leitschadstoff** = Komponente mit dem höchsten Teilindex, bei Gleichstand der höhere
    `y`-Wert (gemessen: Wert relativ zur Obergrenze der „sehr gut"-Klasse, also über
    Komponenten vergleichbar). Im Index kommen gemessen NO₂, O₃ und PM10 vor.
  * **Live-Abgleich** (21.09.2026, 12:00 MESZ): 388 Stationen, `stand` 09:00 MEZ;
    Stichprobe DENI143 (Oldenburg Heiligengeistwall, ID 1025) roh Index 1, NO₂ 31 (Teilindex 1),
    PM10 15, unvollständig — die Ebene zeigt „gut", Leitschadstoff NO₂, dieselben Werte.
- **Lizenz-Vorbehalt Luftqualität:** weder die API noch die Luftdaten-Seiten des UBA nennen eine
  Lizenz. Die Einordnung als Datenlizenz Deutschland – Namensnennung – 2.0 stammt aus
  Sekundärquellen (GDI-DE-Metadatensatz „Luftdaten Deutschland API", Open-Data-Katalog der
  Stadt Oldenburg). Die Pflicht-Attribution `Umweltbundesamt` wird unabhängig davon immer
  mitgeführt. Vor einer kommerziellen Weiterverwertung ist die Lizenzlage direkt beim UBA zu
  klären.
- **Luftbild** ist bewusst **keine** Fachebene, sondern gehört als weiterer benannter
  Online-Style in die Server-`KarteConfig` (`online_styles`), da es eine Basiskarte (Raster)
  und kein Overlay ist.

## Bewusst zurückgestellt (v1)

- **LHP-Pegeldetails (`get_infospegel.php`):** liefert Wasserstand, Gewässer und Zeitpunkt
  je Pegel — aber nur als **Einzelabruf** und ebenfalls nur gegen einen gültigen `ki`. Für
  ~2070 Pegel wäre das ein N+1 gegen ein Behördenportal; das Akzeptanzkriterium („Pegel mit
  aktiver Meldestufe sichtbar und unterscheidbar") trägt `get_lagepegel.php` allein. Wer die
  Zentimeter braucht, schaltet die PEGELONLINE-Ebene daneben ein — genau diese
  Arbeitsteilung ist der Zweck der Ebene: dort der rohe Messwert, hier die amtliche
  Bewertung.
- **LHP-Gebietsflächen (`bundesland.{version}.geojson` + `get_infosbundesland.php`):** im
  Ticket als „optional" geführt und zurückgestellt. Die Geometrie ist ein statisches
  GeoJSON mit **datierter Dateiversion** im Pfad (z. B. `bundesland.20220405.geojson`) —
  ein einkompilierter Pin verrottet still, sobald das Portal eine neue Fassung ausliefert.
  Die zugehörigen Lagewerte je Bundesland hängen wieder am `ki`. Eigene Entscheidung, kein
  Nebenprodukt dieser Anbindung.
- **Störfallbetriebe (Seveso):** kein bundesweiter, frei nutzbarer Geodatensatz (EEA/eSPIRS
  zugangsbeschränkt, PRTR ≠ Seveso, nur heterogene Länder-WFS ohne CORS).
- **Stromversorgung/Stromausfälle:** keine bundesweit offene Geo-API (nur iframe-Portale).
- **Verkehr abseits der BAB:** die Bewertung aus v1 gilt unverändert — die offene Autobahn-API
  deckt nur Bundesautobahnen ab, nicht die einsatzrelevanten lokalen Sperrungen;
  Mobilithek/DATEX II ist registrierungs-/zertifikatsbasiert. **Was seit LFH-80 da ist**, ist
  genau der eng gefasste Rest: die BAB-Ebene oben als Anfahrts-/Logistik-Hilfe und für die
  Lageaufklärung an der Autobahn. Ein flächendeckender Sperrungs-Layer bleibt zurückgestellt.

## KRITIS aus dem OSM-Extrakt (LFH-83)

Bis LFH-83 fragte die Route je Karten-Ausschnitt die öffentliche Overpass-API ab — erst ab
Zoom 10, höchstens 1° × 1°, gesammelt auf höchstens 4 000 Punkte. Bundesweit war die Ebene
damit nicht zu sehen, und jeder neue Ausschnitt war eine weitere Anfrage an eine fremde
Fair-Use-Instanz. Jetzt:

- **Quelle:** der Deutschland-Extrakt von Geofabrik (`germany-latest.osm.pbf`, am
  21.09.2026 4,84 GB, Geofabrik leitet auf Spiegel wie `ftp5.gwdg.de` um). Die URL ist über
  `--kritis-extrakt-url` / `LIFELINE_KRITIS_EXTRAKT_URL` auf einen eigenen Spiegel
  umstellbar (nur https).
- **Auswahl:** exakt die Tags der früheren Overpass-Query — `amenity=hospital|clinic`
  (Krankenhaus), `amenity=nursing_home` und `social_facility=*` (Pflege),
  `amenity=school|kindergarten` (Schule/Kita), `man_made=water_works|water_tower` (Wasser),
  `power=substation` (Umspannwerk), `amenity=fire_station` (Feuerwehr), `amenity=police`
  (Polizei). Flächen (Ways, Multipolygon-Relations) werden zur Mitte ihrer Bounding-Box,
  wie Overpass `out center`.
- **Takt:** Seit LLH-1546 per Vorgabe **aus**, damit keine Installation ungefragt Gigabytes
  zieht. Eingeschaltet (`--kritis-extrakt true`) wird 60 s nach dem Start, danach
  stündlich wird geprüft, ob der Bestand älter als das Intervall ist (Vorgabe 168 h,
  `--kritis-extrakt-intervall-stunden`). Vor dem Download ein `HEAD`: gleiche `ETag`
  bzw. `Last-Modified` → kein Download, nur der Zeitpunkt wird fortgeschrieben. Die Datei
  liegt nur während des Imports unter `<karten-dir>/kritis/` und wird danach immer gelöscht.
- **Einschalten:** `--kritis-extrakt true` / `LIFELINE_KRITIS_EXTRAKT=true`. Abgeschaltet
  (Vorgabe, auch in der Playwright-Suite) und ohne früheren Bestand meldet die Ebene `offline`;
  ein vorhandener Bestand bleibt gültig, wird aber nicht mehr erneuert.
- **Ausfall:** Scheitert ein Lauf (Netz, Platte, kaputte Datei, Extrakt ohne ein einziges
  Objekt), bleibt der bisherige Bestand samt `stand` stehen, und der nächste stündliche Tick
  versucht es erneut. Getauscht wird atomar über Staging-Tabellen.
- **Stand:** `stand` in der Antwort ist das `Last-Modified` der Extrakt-Datei (RFC 3339), wie
  der ausliefernde Spiegel es meldet — nicht der Abrufzeitpunkt. Geofabrik baut den Extrakt
  täglich, der Wert liegt also nahe am OSM-Datenstand; exakt wäre der
  `osmosis_replication_timestamp` im PBF-Kopf, den der Import nicht liest.
- **Fehlschläge:** Scheitert ein Lauf erst beim oder nach dem Download, wird frühestens nach
  6 h erneut geladen (`FEHLER_ABSTAND`) — sonst lüde jeder stündliche Tick die 4–5 GB neu.
  Eine Zeitsperre statt eines Header-Vergleichs, weil die Spiegel unterschiedliche `ETag`s
  melden. Ein gescheitertes `HEAD` (kein Netz) sperrt nicht.
- **Verdichtung:** Liegen mehr als 5 000 Objekte im Ausschnitt, liefert die Route
  Sammelpunkte (`sammelpunkt: true`, `anzahl`) aus einem fest am Nullmeridian/Äquator
  verankerten Raster (0,01° bis 20°, kleinste Weite mit höchstens 5 000 Zellen). Die Zellen
  werden beim Import je Rasterstufe vorberechnet (`kritis_zelle`). Eine Zelle zählt immer
  ganz, damit Bündel beim Pannen nicht ihre Zahl ändern. Die Karte bündelt Einzelobjekte
  und Sammelpunkte zusätzlich selbst (`cluster: true`, Zahl = Summe der `anzahl`).

**Messung am echten Extrakt** (21.09.2026, Stand `Mon, 21 Sep 2026 01:43:18 GMT`,
Release-Build, Apple Silicon, 16 Kerne):

| Größe | Wert |
|---|---|
| KRITIS-Objekte | 263 394 (Node 76 535 · Way 184 560 · Relation 2 299) |
| je Kategorie | Umspannwerk 107 616 · Schule/Kita 82 584 · Feuerwehr 29 164 · Pflege 25 895 · Wasser 9 203 · Krankenhaus 5 039 · Polizei 3 893 |
| Einlesen, alle 16 Kerne | 50 s, Spitze **3,6 GB** RSS |
| Einlesen, 4 Threads (so läuft der Import) | ~185 s, Spitze ~0,6 GB RSS |
| Tausch inkl. Zellen | 8 s |
| Cache-DB danach | 81 MB |
| Abfrage DE / NRW / Köln | 47 ms (1 290 Sammelpunkte) · 15 ms (2 871) · 17 ms (1 490 Einzelobjekte) |

Der Import läuft deshalb in einem eigenen Pool mit **4 Threads**: dreimal so lang, aber
ein Sechstel des Speichers, und die übrigen Kerne bleiben dem Einsatzbetrieb. Im Dev-Build
sind `osmpbf`, `protobuf`, `flate2` und `miniz_oxide` optimiert übersetzt
(`[profile.dev.package.*]` in `Cargo.toml`), damit ein eingeschalteter Import
(`--kritis-extrakt true`) auch im Dev-Stack in vertretbarer Zeit läuft.

**Abhängigkeit `osmpbf`:** zieht `memmap2` 0.5.10 mit, für das `cargo audit` seit
Einführung RUSTSEC-2026-0186 („unsound": ungeprüfter Zeiger-Offset) als **erlaubte Warnung**
meldet. Der Import liest über `ElementReader::from_path` (gepufferter Dateileser), nicht über
den mmap-Weg der Crate; die betroffene Funktion wird nicht aufgerufen. Neu bewerten, wenn
jemand auf `Mmap`/`from_mmap` umstellt oder `osmpbf` eine Version mit neuerem `memmap2`
bringt.

**Grenzen:** Das ist keine amtliche KRITIS-Liste, sondern, was in OSM getaggt ist — Lücken
und Fehlklassifikationen der Quelle werden übernommen (`social_facility=*` ist breit und
bewusst unverändert aus der Overpass-Zeit übernommen). Der Geltungshinweis im Panel sagt
das sichtbar.

## Copernicus EMS (LLH-1200)

Der Copernicus Emergency Management Service wertet auf Anforderung Satellitenbilder aus:
Abgrenzung (DEL) der Überflutungs- oder Brandfläche mit Wassertiefe, Schadensklassen (GRA) für
Gebäude und Verkehrswege, eine erste Abschätzung (FEP). Die Ebene zeigt sie je Kartenausschnitt
(`karte::copernicus`, ADR-0079, Entwurf
`docs/superpowers/specs/2026-11-21-wqafyn8u-copernicus-ems-fachebene-design.md`).

- **Auswahl:** Aktivierungen mit Produkten, deren Mittelpunkt höchstens 500 km vom Ausschnitt
  liegt; ohne `archiv=1` nur laufende und solche, die höchstens 30 Tage zuvor geändert wurden. Ein
  Gebiet zählt, wenn das Rechteck um seinen Umriss den Ausschnitt schneidet. Aktivierungen mit
  `sensitive: true` bleiben draußen.
- **Produktwahl:** je Gebiet und Produktart der jüngste gelieferte Stand (`statusCode F`) mit
  Ebenen, nach Monitoring-Nummer, dann Version. FEP nur, solange es kein DEL gibt. Gezeigt werden
  beobachtete Fläche, größte Ausdehnung, Wassertiefe, nicht ausgewertete Flächen, Gebäude und
  Verkehrswege; modellierte Flächen und Referenzdaten nicht.
- **Umriss:** Jedes Gebiet kommt als Feature `klasse: gebiet` mit. Was außerhalb liegt, hat
  Copernicus nicht ausgewertet; eine leere Fläche dort heißt nicht „trocken“.
- **Grenzen:** Ausschnitt höchstens 3° je Achse, Mindest-Zoom 10, höchstens 40 Ebenen-Dateien und
  6 MiB Features je Antwort (darüber `gekuerzt` am Gebiet, die Ebenenzeile sagt „weiter
  hineinzoomen“). Fachebenen gehen ungepackt hinaus; 6 MiB kommen auch über eine schmale
  Funkverbindung vor dem Abbruch des Clients an. Jede Datei liest `http_begrenzt` mit
  `DECKEL_FACHEBENE`, und nur vom S3-Host der Quelle. WKT wird höchstens drei Ebenen tief
  gelesen.
- **Ausschnitt:** Jedes Feature, dessen Rechteck den Ausschnitt nicht schneidet, fällt weg
  (`filter_ausschnitt`: der auf 2 Stellen gerundete Ausschnitt des Cache-Schlüssels, um 0,005°
  nach außen). Der Gebietsumriss kommt immer mit.
- **Archiv:** Der Schalter „Ältere Aktivierungen“ in der Ebenenzeile gilt nur bis zum Neuladen;
  er reist weder in gespeicherte Kartenansichten noch in den Browserspeicher.
- **Altbestand vor 2023 (LLH-2022, ADR-0099):** Die Detail-Schnittstelle verlangt dort eine
  Anmeldung. Ausgewählte Aktivierungen stehen deshalb im Katalog
  `crates/lifeline-fachmodule/src/karte/copernicus_altbestand.json`, heute EMSR517 (Hochwasser Westdeutschland 2021, 17
  Gebiete, 23 Produkte). Mit „Ältere Aktivierungen“ lädt der Server das Vector Package je
  gezeigtem Produkt (höchstens 6 je Antwort und 2 gleichzeitig, Download höchstens 48 MiB, nur
  vom Präfix `https://cems-mapping-website.s3.eu-west-1.amazonaws.com/static/activations/`;
  ein eigener Client verfolgt Weiterleitungen nur innerhalb dieses Präfixes) und liest daraus nur die GeoJSON-Dateien des Umrisses und der bekannten Ebenen
  (höchstens 200 Einträge, 16 MiB je Eintrag, 32 MiB zusammen). Gebäude und Straßen nur aus
  `GRA`; in `DEL` sind sie Referenzdaten. Die Pakete nennen keine Aufnahmezeit: Es zählt die
  Lieferzeit, und Liste wie Inspector sagen „Lieferung“. Fehlt ein Paket, zeigt das Gebiet sein
  Rechteck und trägt „unvollständig“.
- **Einen Eintrag pflegen:** Auf `https://mapping.emergency.copernicus.eu/activations/EMSRnnn/`
  stehen je Produkt Lieferzeit und Link „Vector Package (.zip)“. Je Gebiet kommen Nummer, Name
  (`locality` aus `…_areaOfInterestA_…json` im ZIP) und das Rechteck um diesen Umriss
  (`[west, süd, ost, nord]`, nach außen gerundet) in den Katalog, je Produkt Typ (`DEL`, `GRA`),
  Monitoring-Nummer (0 für `PRODUCT`), Version, Lieferzeit (UTC) und ZIP-Adresse. Die Tests in
  `copernicus_alt.rs` prüfen Format, Präfix und doppelte Codes.
- **Nicht angebunden:** Aktivierungen vor März 2023 außerhalb des Katalogs, und für den
  Altbestand die Rasterbilder (COG): Die Vector Packages enthalten keine. EFAS-Echtzeitdaten gibt
  es nur für Partner.

## Copernicus-Satellitenbilder (LLH-2021)

Zu optischen Produkten liefert Copernicus das Orthobild als Cloud Optimized GeoTIFF unter dem
S3-Host der Ebenen (`layers[]` mit `format: "cog"`, Sensor und Aufnahme aus `images[]` über den
Dateinamen). Die Ebene `copernicus_bilder` zeigt sie als Kacheln des eigenen Servers
(`karte::cog`, `karte::copernicus_bilder`, ADR-0100, Entwurf
`docs/superpowers/specs/2026-11-24-h11vkn1p-copernicus-cog-rasterbilder-design.md`).

- **Auswahl:** dieselbe Kette wie die Auswertung (`select_im_ausschnitt`); Bilder nur der dort
  gewählten Produkte. Ein Gebiet, dessen gezeigtes Produkt Radar ist, hat kein Bild, auch wenn ein
  jüngeres Monitoring ohne Flächen eines hätte (EMSR728 Stuttgart).
- **Liste:** `GET /api/map/overlays/copernicus/images?bbox=…[&archiv=1]`, Umschlag wie jede
  Fachebene; je Bild Umriss, Kennung (16 Hex-Zeichen von SHA-256 über den Pfad), Zoomgrenzen und
  `darstellbar`. Höchstens 20 Bilder (`MAX_BILDER`), darüber `gekuerzt`.
- **Kacheln:** `GET /api/map/overlays/copernicus/images/{bild}/{z}/{x}/{y}`, PNG 256 px,
  nur mit Sitzung (`KartenZugriff`), `Cache-Control: private, max-age=86400, immutable`. Der Server liest per HTTP-Range erst 16 KiB
  Kopf (höchstens 1 MiB in bis zu 8 Runden), dann je Zielkachel höchstens 4 Quellkacheln der
  passenden Übersicht (je höchstens 2 MiB komprimiert, entpackt nie mehr als eine Kachel; höchstens
  4 Render-Läufe gleichzeitig). Kopf und Kacheln liegen im Kachel-Cache (256 MiB, LRU); jede
  Listenantwort legt verdrängte Köpfe neu an.
- **Nur EPSG:3857:** Gelesen werden gekachelte 8-Bit-Bilder mit höchstens 512 px Kachelkante mit 1, 3 oder 4 Kanälen, Deflate, LZW,
  JPEG oder unkomprimiert, Prädiktor 1 oder 2. Anderes heißt „nicht darstellbar“, nie umprojiziert.
- **Fehler:** unbekannte Kennung 404, falsche Kachel 400, außerhalb des Bildes oder unter dem
  Mindest-Zoom 204, Quelle weg und Kachel nicht im Cache 502.
