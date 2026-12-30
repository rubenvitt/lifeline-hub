import type { GlobalToken } from 'antd';
import type { FachebeneQuelle, FachebeneStatus, FeatureCollection } from '../../api/fachebenen';
import {
  copernicusKlasse,
  hochwasserKlasse,
  luftqualitaetIndex,
  odlStufe,
  type StatusDarstellung,
} from '../../theme/statusFarben';
import { copernicusDarstellung, copernicusRadius, faerbeCopernicus } from './copernicusStil';
import { faerbeHochwasser, hochwasserDarstellung, hochwasserRadius } from './hochwasserStil';
import {
  faerbeLuftqualitaet,
  luftqualitaetDarstellung,
  luftqualitaetRadius,
} from './luftqualitaetStil';
import { faerbeOdl, odlDarstellung, odlRadius } from './odlStil';

type Feature = FeatureCollection['features'][number];

/**
 * Mindest-Zoom für Ebenen, die ihn über `minZoom` tragen — heute allein Energie: deren Backend
 * fragt Overpass live und lehnt Ausschnitte über {@link ENERGIE_MAX_SPANNE_GRAD} ab. Darunter steht
 * der Hinweis „näher heranzoomen" statt einer Anfrage.
 */
export const BBOX_MIN_ZOOM = 10;

/**
 * Größte Spanne eines Energie-Ausschnitts in Grad je Achse — wie `ENERGIE_MAX_SPANNE_GRAD` im
 * Backend (`crates/lifeline-fachmodule/src/karte/quellen.rs`). Der Zoom allein bremst nicht: bei Zoom 10 zeigt ein breiter
 * Schirm mehr als ein Grad. Das Frontend prüft selbst, statt eine Anfrage zu schicken, die mit 400
 * abgelehnt wird und die Ebene auf „offline" setzt.
 */
const ENERGIE_MAX_SPANNE_GRAD = 3;

/**
 * Passt ein Ausschnitt `west,sued,ost,nord` in die Energie-Grenze? Rein und exportiert. Ein
 * nicht lesbarer Ausschnitt gilt als passend — über ihn entscheidet das Backend.
 */
export function fitsEnergieAusschnitt(bbox: string): boolean {
  return fitsAusschnitt(bbox, ENERGIE_MAX_SPANNE_GRAD);
}

/**
 * Größte Spanne eines Copernicus-Ausschnitts in Grad je Achse — wie `COPERNICUS_MAX_SPANNE_GRAD`
 * im Backend (`crates/lifeline-fachmodule/src/karte/copernicus.rs`, LLH-1200). Ein großes Hochwasser liefert je Gebiet
 * mehrere MB; ganz Deutschland auf einmal wäre zu viel.
 */
const COPERNICUS_MAX_SPANNE_GRAD = 3;

/** Passt ein Ausschnitt in die Copernicus-Grenze? Regeln wie {@link fitsEnergieAusschnitt}. */
export function fitsCopernicusAusschnitt(bbox: string): boolean {
  return fitsAusschnitt(bbox, COPERNICUS_MAX_SPANNE_GRAD);
}

function fitsAusschnitt(bbox: string, maxSpanne: number): boolean {
  const t = bbox.split(',').map(Number);
  if (t.length !== 4 || t.some((n) => Number.isNaN(n))) return true;
  const [w, s, e, n] = t;
  return e - w <= maxSpanne && n - s <= maxSpanne;
}

/** Eine Zeile der Panel-Legende: Wort und Rolle aus dem Vertrag, Durchmesser wie auf der Karte. */
export interface KlassenEintrag {
  schluessel: string;
  darstellung: StatusDarstellung;
  /** Kreisradius in px — derselbe Wert, den die Einfärbung ins Feature schreibt. */
  radius: number;
}

/**
 * Einfärbung je Klasse (LFH-592). Legende und Einfärbung hängen an EINER Eigenschaft: eine Ebene,
 * die ihre Punkte je Feature färbt, zeigt im Panel ihre Legende statt des Ebenenpunkts — ihre
 * Ebenenfarbe (`fachebeneFarbe`, LFH-593) käme auf der Karte nirgends vor.
 */
export interface Klassenfarben {
  /** In der Reihenfolge des Vertrags (`theme/statusFarben.ts`). */
  legende: readonly KlassenEintrag[];
  /** Backt Rollenfarbe und Radius je Feature ein (`useFachebenen`). */
  faerbe: (fc: FeatureCollection, token: GlobalToken) => FeatureCollection;
}

/** Schlüssel eines Vertrags in seiner Reihenfolge — die Reihenfolge der Legende. */
function klassenVon<K extends string>(vertrag: Record<K, unknown>): K[] {
  return Object.keys(vertrag) as K[];
}

/**
 * Legende aus den Klassen eines Vertrags und den Lesefunktionen des Stilmoduls — nichts wird neu
 * erfunden. Wort und Rolle kommen über dieselbe `…Darstellung`-Funktion, die auch der Inspector
 * liest; die Karte selbst bleibt in `theme/statusFarben.ts` (Guard `statusVertrag.guard.test.ts`).
 */
function legendeAus<K extends string>(
  klassen: readonly K[],
  darstellung: (k: K) => StatusDarstellung,
  radius: (k: K) => number,
): KlassenEintrag[] {
  return klassen.map((schluessel) => ({
    schluessel,
    darstellung: darstellung(schluessel),
    radius: radius(schluessel),
  }));
}

export interface FachebeneDef {
  key: FachebeneQuelle;
  label: string;
  // Keine Farbe: die Ebenenfarbe hängt am Modus und steht im Farbvertrag
  // (`fachebeneFarbe` in `theme/statusFarben.ts`, LFH-593).
  geometrieTyp: 'polygon' | 'punkt';
  /**
   * Poll-Intervall in ms (Frontend refetchInterval), `0` = kein Hintergrund-Takt.
   *
   * Liegt unter der Server-TTL (LFH-856, Wächter in `fachebenen.test.ts`). Der Server erneuert
   * einen abgelaufenen Stand erst, wenn ihn ein Abruf anfragt, und liefert diesem noch den alten
   * (`liefere_mit_swr`); den neuen sieht erst der nächste Poll. Mit nur einem Client ist der
   * gezeigte Stand also bis zu TTL + 2 × Takt alt, bei `pollMs == TTL` das Dreifache der TTL.
   * Ein Poll ohne neuen Stand kostet seit LFH-594 nur ein 304 (194 B Kopf); wie oft ein 200 mit
   * voller Nutzlast kommt, bestimmt die TTL, nicht der Takt. Auf dem Server kostet jeder Poll
   * weiter Lesen, Serialisieren und Hashen (Autobahn ~9 ms) — Messung je Ebene in
   * `docs/fachebenen-quellen.md`.
   */
  pollMs: number;
  /** True → braucht Karten-Viewport-bbox (kein Hintergrund-Polling, Refetch bei moveend). */
  bboxAbhaengig: boolean;
  /**
   * Dauerhaft sichtbarer Geltungsbereich der Quelle — als Text unter dem Label, nicht als Tooltip:
   * auf einem Touch-Gerät gibt es kein Hovern, und wer die Ebene für flächendeckend hält, plant auf
   * einer Grundlage, die es nicht gibt.
   */
  geltung?: string;
  /**
   * Takt, solange die Ebene noch keinen brauchbaren Stand hat — nur für Quellen, deren erster Lauf
   * serverseitig im Hintergrund läuft und die solange `offline` melden. Sonst wartete der Bediener
   * bis zum nächsten regulären Poll auf Daten, die nach ~30 s da sind.
   */
  aufwaermPollMs?: number;
  /**
   * Punkte der Ebene auf der Karte bündeln: die Source wird mit `cluster: true` angelegt, dazu
   * Bündel-Kreis und Bündel-Zahl (`fachebenenLayer.ts`). Heute nur KRITIS (bundesweit
   * hunderttausende Objekte, der Server verdichtet ab 5 000 zusätzlich zu Sammelpunkten).
   */
  buendeln?: boolean;
  /**
   * Mindest-Zoom, unter dem die Ebene nicht gefragt wird. Gilt nur für Ebenen, die ihn hier tragen
   * (heute Energie); KRITIS fragt in jeder Zoomstufe.
   */
  minZoom?: number;
  /**
   * Alter in Minuten, ab dem der Stand der Ebene als veraltet gekennzeichnet wird (LFH-591). Aus
   * dem Takt der Quelle abgeleitet: mehrere reguläre Erneuerungen ausgefallen UND der Inhalt hätte
   * in dieser Zeit etwas Neues sagen können. Begründung je Ebene in `docs/fachebenen-quellen.md`.
   */
  veraltetNachMin: number;
  /**
   * Nur für Ebenen, deren Punkte die Karte je Klasse einfärbt (heute Hochwasser, ODL,
   * Luftqualität). Dann ist die Ebenenfarbe bloß Rückfall für den Inspector-Akzent, und das Panel zeigt
   * statt des Ebenenpunkts die Legende.
   */
  klassenfarben?: Klassenfarben;
  /**
   * Nur Copernicus (LLH-1200): Die Ebene liefert Flächen, Linien und Punkte gemischt und färbt
   * jede Fläche nach ihrer `farbe`. `fachebenenLayer.ts` legt dafür zusätzlich einen Linien- und
   * einen Kreis-Layer an; Features mit `klasse: 'gebiet'` erscheinen nur als gestrichelter Umriss.
   */
  gemischteGeometrie?: boolean;
  /**
   * Nur die Copernicus-Satellitenbilder (LLH-2021): Die Ebene zeichnet keine Features. Jedes Feature
   * beschreibt ein Bild, und die Karte legt je Bild eine Rasterquelle an
   * (`copernicusBildLayer.ts`), unter allen Fachebenen, ohne Klickebene.
   */
  darstellung?: 'raster';
  /**
   * Nur die Drohnenlage (LLH-2106): Punkte, Linien und Flächen gemischt, je Feature nach
   * `properties.kind` (`aircraft` | `track` | `element` | `photo`) gezeichnet. Lädt über die
   * Einsatzroute, nicht über `/api/map/overlays` (`loadDrohneFachebene`).
   */
  drohnenlage?: boolean;
}

export const FACHEBENEN: Record<FachebeneQuelle, FachebeneDef> = {
  nina: {
    key: 'nina',
    label: 'Amtliche Warnungen (NINA)',
    geometrieTyp: 'polygon',
    // TTL 90 s. Warnungen: eine neue muss schnell sichtbar sein, ein 200 ist klein (~10 KB);
    // schlechtester Fall 2,5 statt 4,5 min.
    pollMs: 30_000,
    bboxAbhaengig: false,
    // Warnungen: eine neue muss schnell sichtbar sein.
    veraltetNachMin: 15,
  },
  dwd: {
    key: 'dwd',
    label: 'Wetterwarnungen (DWD)',
    geometrieTyp: 'polygon',
    // TTL 300 s. Warnungen wie NINA, der DWD gibt sie laufend heraus; ein 200 hängt an der Lage
    // (ohne Warnung 290 B). Schlechtester Fall 7 statt 15 min.
    pollMs: 60_000,
    bboxAbhaengig: false,
    veraltetNachMin: 30,
  },
  pegelonline: {
    key: 'pegelonline',
    label: 'Pegel / Hochwasser',
    geometrieTyp: 'punkt',
    // TTL 300 s. Messwerte im 15-Minuten-Takt, ein 200 ~225 KB: ein Drittel der TTL reicht,
    // schlechtester Fall gut 8 statt 15 min.
    pollMs: 100_000,
    bboxAbhaengig: false,
    veraltetNachMin: 60,
  },
  hochwasser: {
    key: 'hochwasser',
    label: 'Hochwasser-Meldeklassen (LHP)',
    geometrieTyp: 'punkt',
    // TTL 300 s. Die Meldeklasse ist eine amtliche Warnstufe (Anlass von LFH-591) und bekommt den
    // Takt der DWD-Warnungen, obwohl ein 200 ~400 KB wiegt. Schlechtester Fall 7 statt 15 min.
    pollMs: 60_000,
    bboxAbhaengig: false,
    veraltetNachMin: 60,
    klassenfarben: {
      legende: legendeAus(klassenVon(hochwasserKlasse), hochwasserDarstellung, hochwasserRadius),
      faerbe: faerbeHochwasser,
    },
  },
  luftqualitaet: {
    key: 'luftqualitaet',
    label: 'Luftqualität (UBA)',
    geometrieTyp: 'punkt',
    // TTL 900 s; die Quelle liefert Stundenwerte mit ~2 h Verzug, ein 200 ~170 KB. Ein Drittel
    // der TTL holt eine neue Stunde 20 min früher (25 statt 45 min), schneller bringt nichts.
    pollMs: 300_000,
    bboxAbhaengig: false,
    geltung: 'nur an Messstationen',
    // Der Verzug der Quelle (~2 h) zählt nicht als Veraltung.
    veraltetNachMin: 4 * 60,
    klassenfarben: {
      legende: legendeAus(
        klassenVon(luftqualitaetIndex),
        luftqualitaetDarstellung,
        luftqualitaetRadius,
      ),
      faerbe: faerbeLuftqualitaet,
    },
  },
  odl: {
    key: 'odl',
    label: 'Strahlung / ODL (BfS)',
    geometrieTyp: 'punkt',
    // TTL 600 s; die Quelle liefert Stundenwerte, ein 200 ~580 KB. Die halbe TTL reicht für
    // einen Stundentakt: schlechtester Fall 20 statt 30 min.
    pollMs: 300_000,
    bboxAbhaengig: false,
    geltung: 'nur ortsfeste BfS-Sonden, keine Einsatzmessungen',
    // Zwei Stundenwerte verpasst, plus Verzug der Quelle.
    veraltetNachMin: 3 * 60,
    klassenfarben: {
      legende: legendeAus(klassenVon(odlStufe), odlDarstellung, odlRadius),
      faerbe: faerbeOdl,
    },
  },
  autobahn: {
    key: 'autobahn',
    label: 'Autobahn-Lage (BAB)',
    geometrieTyp: 'punkt',
    // TTL 600 s; die Ebene aggregiert 111 Autobahnen × 3 Dienste, ein 200 ~1,7 MB. Sperrungen
    // sollen nicht eine halbe Stunde auf sich warten lassen: schlechtester Fall 14 statt 30 min.
    // Der Takt bleibt über der Laufzeit einer Erneuerung (~25 s), sonst holte der nächste Poll
    // noch den alten Stand.
    pollMs: 120_000,
    bboxAbhaengig: false,
    // Der erste Lauf hängt an keinem Request (`fetch_autobahn`), die Ebene meldet solange
    // `offline`. 20 s fallen nicht auf und trommeln einen gestörten Anbieter nicht — die Antwort
    // ist dann eine winzige Leer-Antwort aus dem Backend.
    aufwaermPollMs: 20_000,
    geltung: 'nur Bundesautobahnen',
    veraltetNachMin: 60,
  },
  autobahn_parken: {
    key: 'autobahn_parken',
    label: 'Lkw-Parkplätze (BAB)',
    geometrieTyp: 'punkt',
    // LLH-1637: Rastanlagen sind statisch, der Server holt sie einmal am Tag (TTL 24 h). Ein Poll
    // ohne neuen Stand kostet nur ein 304; 30 min holen einen neuen Tagesstand ohne Hast.
    pollMs: 30 * 60_000,
    bboxAbhaengig: false,
    // Der erste Lauf hängt wie bei `autobahn` an keinem Request (`fetch_autobahn_parken`).
    aufwaermPollMs: 20_000,
    geltung: 'nur Rastanlagen an Bundesautobahnen, ohne Belegung',
    // 1,5 × TTL wie Energie, unter dem Cache-Deckel von 48 h (`cache::MAX_ALTER_SEKUNDEN`): auf
    // dem Deckel verschwände der Stand genau dann, wenn er als veraltet gälte.
    veraltetNachMin: 36 * 60,
  },
  kritis: {
    key: 'kritis',
    label: 'KRITIS / sensible Objekte',
    geometrieTyp: 'punkt',
    // bbox-getrieben: neue Daten kommen mit jeder Kartenbewegung, nicht über einen Takt.
    pollMs: 0,
    bboxAbhaengig: true,
    // Der erste Import des OSM-Extrakts läuft minutenlang, die Ebene meldet solange `offline`; ohne
    // Aufwärm-Takt erschiene der Bestand erst beim nächsten Pannen.
    aufwaermPollMs: 30_000,
    buendeln: true,
    geltung: 'OpenStreetMap, wöchentlich · nicht amtlich',
    // Zwei Importläufe im Vorgabe-Intervall (7 Tage) verpasst.
    veraltetNachMin: 14 * 24 * 60,
  },
  energie: {
    key: 'energie',
    label: 'Energieanlagen',
    geometrieTyp: 'punkt',
    // Wie KRITIS: kein Hintergrund-Polling, Refetch nur über den Ausschnitt (serverseitig 24 h
    // frisch).
    pollMs: 0,
    bboxAbhaengig: true,
    // Energie fragt Overpass live je Ausschnitt; das Backend lehnt alles über
    // ENERGIE_MAX_SPANNE_GRAD ab. Erst ab dieser Zoomstufe wird gefragt.
    minZoom: BBOX_MIN_ZOOM,
    // 1,5 × Server-TTL, unter dem Cache-Deckel von 48 h.
    veraltetNachMin: 36 * 60,
  },
  copernicus: {
    key: 'copernicus',
    label: 'Satellitenauswertung (Copernicus EMS)',
    geometrieTyp: 'polygon',
    gemischteGeometrie: true,
    // TTL 1800 s. Bei einer laufenden Aktivierung kommen über Stunden neue Produkte; ein Takt von
    // einem Drittel der TTL zeigt sie spätestens nach ~50 statt 90 min. Ein Poll ohne neuen
    // Stand kostet ein 304.
    pollMs: 600_000,
    // Ein kalter Abruf holt Liste, Details und bis zu 40 Ebenen und antwortet nach 10 s mit
    // `offline`, während er im Hintergrund weiterläuft (`COPERNICUS_WARTE`).
    aufwaermPollMs: 15_000,
    bboxAbhaengig: true,
    minZoom: BBOX_MIN_ZOOM,
    geltung: 'nur wo Copernicus aktiviert wurde; vor 2023 nur ausgewählte',
    // Alter des Abrufs, nicht des Bildes: vier verpasste Erneuerungen. Das Alter der Aufnahme
    // zeigt der Inspector.
    veraltetNachMin: 120,
    klassenfarben: {
      legende: legendeAus(klassenVon(copernicusKlasse), copernicusDarstellung, copernicusRadius),
      faerbe: faerbeCopernicus,
    },
  },
  copernicus_bilder: {
    key: 'copernicus_bilder',
    label: 'Copernicus-Satellitenbilder',
    geometrieTyp: 'polygon',
    darstellung: 'raster',
    // Gleiche TTL wie die Vektorebene (`COPERNICUS_TTL`), gleicher Takt und Aufwärmtakt: ein kalter
    // Abruf lädt zusätzlich bis zu 20 Bildköpfe.
    pollMs: 600_000,
    aufwaermPollMs: 15_000,
    bboxAbhaengig: true,
    minZoom: BBOX_MIN_ZOOM,
    geltung: 'nur optische Aufnahmen, nur wo Copernicus aktiviert wurde',
    veraltetNachMin: 120,
  },
  drohne: {
    key: 'drohne',
    label: 'Drohnenlage (Suchlage)',
    geometrieTyp: 'punkt',
    drohnenlage: true,
    // Kein Server-Cache: die Lage liegt im Arbeitsspeicher und erneuert sich im Takt des Adapters
    // (`intervall_vorschlag_s` = 5 s, `crates/lifeline-fachmodule/src/drohne/art.rs`). Ein Poll ohne neuen Stand kostet ein
    // 304. Wächter in `fachebenen.test.ts`.
    pollMs: 5_000,
    bboxAbhaengig: false,
    // Eine Minute ohne neuen Stand ist für ein Fluggerät eine alte Position, nicht „noch frisch“.
    veraltetNachMin: 1,
  },
};

/** Alter eines Fachebenen-Stands, wie Panel und Inspector es zeigen (LFH-591). */
export interface FachebeneAlter {
  /** Abrufzeitpunkt des Servers (RFC 3339, UTC), unverändert. */
  abgerufen: string;
  /** Älter als `veraltetNachMin` der Ebene; genau auf der Schwelle noch nicht. */
  veraltet: boolean;
}

/**
 * Stuft den Abrufzeitpunkt einer Ebene gegen ihre Schwelle ein — rein und exportiert, `jetztMs`
 * kommt vom Aufrufer (`useMinutenTakt`), damit die Einstufung ohne neuen Abruf mitaltert. Ohne
 * oder mit unlesbarem Zeitpunkt `null`: dann steht keine Angabe da, keine geratene. Ein Zeitpunkt
 * in der Zukunft (Uhrenversatz Server ↔ Browser) zählt als Alter 0.
 */
export function fachebeneAlter(
  key: FachebeneQuelle,
  abgerufen: string | undefined,
  jetztMs: number,
): FachebeneAlter | null {
  if (!abgerufen) return null;
  const t = Date.parse(abgerufen);
  if (Number.isNaN(t)) return null;
  const alterMin = Math.max(0, jetztMs - t) / 60_000;
  return { abgerufen, veraltet: alterMin > FACHEBENEN[key].veraltetNachMin };
}

/** Eine Copernicus-Aktivierung im Ausschnitt, wie die Zeile im Ebenenbaum sie nennt (LLH-1200). */
export interface CopernicusAktivierung {
  emsr: string;
  /** Ein Gebiet der Aktivierung kam ohne alle Ebenen (Quelle lieferte eine nicht). */
  unvollstaendig: boolean;
  /** Ein Gebiet wurde an der Obergrenze der Antwort gekürzt: hineinzoomen zeigt mehr. */
  gekuerzt: boolean;
  /** Jüngste Aufnahme ihrer gezeigten Gebiete, UTC im Wire-Format; fehlt, wenn die Quelle keine nennt. */
  aufnahme?: string;
  /**
   * Jüngste Lieferung, nur wenn keine Aufnahme bekannt ist (Altbestand vor 2023, LLH-2022): die
   * Vector Packages nennen keine Aufnahmezeit.
   */
  geliefert?: string;
}

/**
 * EMSR-Nummern der Antwort, aus den Gebietsumrissen (`klasse: 'gebiet'`), je Aktivierung die
 * jüngste Aufnahme, die jüngste Aktivierung zuerst. Rein und exportiert.
 */
export function copernicusAktivierungen(fc: FeatureCollection): CopernicusAktivierung[] {
  const je = new Map<string, CopernicusAktivierung>();
  for (const f of fc.features) {
    const p = f.properties;
    if (p?.klasse !== 'gebiet' || typeof p.emsr !== 'string') continue;
    const aufnahme = typeof p.aufnahme === 'string' ? p.aufnahme : undefined;
    const geliefert = typeof p.geliefert === 'string' ? p.geliefert : undefined;
    const bisher = je.get(p.emsr) ?? {
      emsr: p.emsr,
      aufnahme: undefined,
      unvollstaendig: false,
      gekuerzt: false,
    };
    je.set(p.emsr, {
      emsr: p.emsr,
      // Wire-Format `YYYY-MM-DD HH:MM:SS`: Textvergleich ist Zeitvergleich.
      aufnahme:
        bisher.aufnahme === undefined || (aufnahme ?? '') > bisher.aufnahme
          ? aufnahme
          : bisher.aufnahme,
      geliefert:
        bisher.geliefert === undefined || (geliefert ?? '') > bisher.geliefert
          ? geliefert
          : bisher.geliefert,
      unvollstaendig: bisher.unvollstaendig || p.unvollstaendig === true,
      gekuerzt: bisher.gekuerzt || p.gekuerzt === true,
    });
  }
  // Zeit, die zählt: Aufnahme, ersatzweise Lieferung (ADR-0099).
  const zeit = (a: CopernicusAktivierung) => a.aufnahme ?? a.geliefert ?? '';
  return [...je.values()]
    .map(({ geliefert, ...a }) =>
      a.aufnahme === undefined && geliefert !== undefined ? { ...a, geliefert } : a,
    )
    .sort((a, b) => zeit(b).localeCompare(zeit(a)));
}

/** Ein Satellitenbild der Ebene `copernicus_bilder`, wie Karte und Ebenenzeile es brauchen (LLH-2021). */
export interface CopernicusBild {
  /** Kennung der Kachelroute: 16 Hex-Zeichen. */
  bild: string;
  emsr: string;
  gebiet: string;
  sensor?: string;
  /** Aufnahmezeit, UTC im Wire-Format `YYYY-MM-DD HH:MM:SS`. */
  aufnahme?: string;
  minZoom: number;
  maxZoom: number;
  /** [west, sued, ost, nord] in WGS84. */
  bounds: [number, number, number, number];
  darstellbar: boolean;
  /** Die Antwort wurde an der Obergrenze gekürzt: hineinzoomen zeigt mehr. */
  gekuerzt: boolean;
}

const BILD_KENNUNG = /^[0-9a-f]{16}$/;

/**
 * Die Bilder der Antwort von `copernicus_bilder`, jüngste Aufnahme zuerst. Ein Feature mit falsch
 * geformter Kennung, Zoomgrenze oder Umriss fällt weg: die Kennung landet in einer Kachel-URL.
 */
export function copernicusBilder(fc: FeatureCollection): CopernicusBild[] {
  const bilder: CopernicusBild[] = [];
  for (const f of fc.features) {
    const p = f.properties ?? {};
    const b = p.bounds;
    if (
      typeof p.bild !== 'string' ||
      !BILD_KENNUNG.test(p.bild) ||
      typeof p.min_zoom !== 'number' ||
      typeof p.max_zoom !== 'number' ||
      !Array.isArray(b) ||
      b.length !== 4 ||
      !b.every((v) => typeof v === 'number' && Number.isFinite(v))
    )
      continue;
    bilder.push({
      bild: p.bild,
      emsr: typeof p.emsr === 'string' ? p.emsr : '',
      gebiet: typeof p.gebiet === 'string' ? p.gebiet : '',
      sensor: typeof p.sensor === 'string' ? p.sensor : undefined,
      aufnahme: typeof p.aufnahme === 'string' ? p.aufnahme : undefined,
      minZoom: p.min_zoom,
      maxZoom: p.max_zoom,
      bounds: b as [number, number, number, number],
      darstellbar: p.darstellbar === true,
      gekuerzt: p.gekuerzt === true,
    });
  }
  // Wire-Format: Textvergleich ist Zeitvergleich; ohne Aufnahme ans Ende.
  return bilder.sort((a, z) => (z.aufnahme ?? '').localeCompare(a.aufnahme ?? ''));
}

/**
 * Sichtbarkeit, wie sie wirkt: Ebenen, die der Betreiber abgeschaltet hat
 * (`KarteConfigAntwort.fachebenen_abgeschaltet`, LLH-2104), gelten als unsichtbar und werden
 * nie abgefragt. Die gespeicherte Wahl bleibt unberührt; ohne Abschaltung kommt dasselbe Objekt
 * zurück, damit Memo-Abhängigkeiten stabil bleiben.
 */
export function ohneAbgeschaltete(
  sichtbar: Record<FachebeneQuelle, boolean>,
  abgeschaltet: readonly string[] | undefined,
): Record<FachebeneQuelle, boolean> {
  if (!abgeschaltet?.length) return sichtbar;
  const wirksam = { ...sichtbar };
  for (const k of fachebeneKeys()) {
    if (abgeschaltet.includes(k)) wirksam[k] = false;
  }
  return wirksam;
}

/** Anzeige-Reihenfolge im Panel. */
export function fachebeneKeys(): FachebeneQuelle[] {
  return [
    'nina',
    'dwd',
    'pegelonline',
    'hochwasser',
    'odl',
    'luftqualitaet',
    'kritis',
    'energie',
    'autobahn',
    'autobahn_parken',
    'copernicus',
    'copernicus_bilder',
    'drohne',
  ];
}

/**
 * Poll-Takt einer Ebene nach ihrem zuletzt gesehenen Status — rein und exportiert. `undefined` und
 * `offline` gelten als „wärmt noch auf" (nur bei Ebenen mit `aufwaermPollMs`); `leer` nicht, das
 * ist ein gültiger Endzustand. Ein Ergebnis `0` schaltet in react-query den Timer ab.
 */
export function fachebeneTakt(key: FachebeneQuelle, status: FachebeneStatus | undefined): number {
  const def = FACHEBENEN[key];
  const waermtAuf = status === undefined || status === 'offline';
  return waermtAuf ? (def.aufwaermPollMs ?? def.pollMs) : def.pollMs;
}

export function istBboxAbhaengig(key: FachebeneQuelle): boolean {
  return FACHEBENEN[key].bboxAbhaengig;
}

/**
 * True, sobald irgendeine bbox-abhängige Ebene sichtbar ist — dann braucht die Seite den
 * Kartenausschnitt. Aus der Registry abgeleitet, damit eine neue bbox-Ebene die Meldung nicht
 * vergisst.
 */
export function braucheViewportBbox(sichtbar: Record<FachebeneQuelle, boolean>): boolean {
  return fachebeneKeys().some((k) => sichtbar[k] && istBboxAbhaengig(k));
}

/** Rasterleiter in Grad, fein → grob. Die kleinste Stufe ist das Stadtraster. */
const RASTER_LEITER = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10] as const;

/**
 * Rasterweite zu einer bbox-Breite (Grad West-Ost): die kleinste Leiterstufe, die mindestens ein
 * Achtel der Breite misst — auf Stadtebene 0,05°, auf Deutschland-Ebene 2°. Die Breite in Länge
 * hängt in Mercator nur am Zoom, Pannen wechselt die Stufe also nicht.
 */
export function rasterWeite(breite: number): number {
  const ziel = breite / 8;
  return RASTER_LEITER.find((w) => w >= ziel) ?? RASTER_LEITER[RASTER_LEITER.length - 1];
}

/**
 * Rastert eine bbox "west,sued,ost,nord" nach außen auf ein Gitter, dessen Weite mit der Breite
 * wächst (`rasterWeite`). Benachbarte Viewports liefern so denselben String → derselbe
 * Query-Schlüssel, KRITIS lädt beim Pannen innerhalb einer Zelle nicht neu. Nach außen gerundet,
 * damit der Ausschnitt stets abgedeckt ist.
 *
 * MapLibre meldet jenseits des Antimeridians Längen über ±180 (Weltkopien), die das Backend mit 400
 * ablehnt. Der Ausschnitt wird deshalb erst um Vielfache von 360° zurückgeschoben, dann gerastert
 * und gekappt. Ergibt das keine gültige bbox (breiter als die Welt, oder `west ≥ ost`), gilt die
 * ganze Welt — eine ausgelassene Anfrage ließe die Ebene dauerhaft leer.
 *
 * `grid` setzt eine feste Rasterweite: Energie nimmt das 0,05°-Stadtraster, weil die Leiter einen
 * Zoom-10-Ausschnitt zu einer unnötig größeren Overpass-Abfrage aufrundete.
 */
export function rasterBbox(bbox: string, grid?: number): string {
  const t = bbox.split(',').map(Number);
  if (t.length !== 4 || t.some((n) => Number.isNaN(n))) return bbox;
  const [w0, s, e0, n] = t;
  if (e0 - w0 >= 360) return WELT_BBOX;
  const versatz = Math.floor(((w0 + e0) / 2 + 180) / 360) * 360;
  const w = w0 - versatz;
  const e = e0 - versatz;
  grid ??= rasterWeite(e - w);
  const ab = (v: number) => Math.floor(v / grid) * grid; // nach unten
  const auf = (v: number) => Math.ceil(v / grid) * grid; // nach oben
  const r = (v: number) => Math.round(v * 1e6) / 1e6; // Fließkomma-Rauschen kappen
  const kappe = (v: number, grenze: number) => Math.min(grenze, Math.max(-grenze, v));
  const ergebnis = [
    r(kappe(ab(w), 180)),
    r(kappe(ab(s), 90)),
    r(kappe(auf(e), 180)),
    r(kappe(auf(n), 90)),
  ];
  const [rw, rs, re, rn] = ergebnis;
  if (!(rw < re) || !(rs < rn)) return WELT_BBOX;
  return ergebnis.join(',');
}

/** Rückfall von {@link rasterBbox}, wenn sich kein gültiger Ausschnitt bilden lässt. */
export const WELT_BBOX = '-180,-90,180,90';

/**
 * Mergt neue Features in `sammlung` (dedupliziert über die Koordinate, begrenzt auf `max`, älteste
 * zuerst entfernt): einmal geladene Objekte einer bbox-Ebene bleiben sichtbar. Mutiert `sammlung`;
 * true bei Änderung.
 */
export function mergeFeatures(
  sammlung: Map<string, Feature>,
  neue: Feature[],
  max: number,
): boolean {
  let geaendert = false;
  for (const f of neue) {
    const key = JSON.stringify(f.geometry?.coordinates ?? null);
    if (!sammlung.has(key)) {
      sammlung.set(key, f);
      geaendert = true;
    }
  }
  if (geaendert) {
    while (sammlung.size > max) {
      const aeltester = sammlung.keys().next().value;
      if (aeltester === undefined) break;
      sammlung.delete(aeltester);
    }
  }
  return geaendert;
}

/** Koordinate als Schlüssel der Sammlung — dieselbe Form wie in {@link mergeFeatures}. */
const koordinatenSchluessel = (f: Feature) => JSON.stringify(f.geometry?.coordinates ?? null);

const herkunftVon = (f: Feature): string => {
  const h = f.properties?.herkunft;
  return typeof h === 'string' ? h : '';
};

/**
 * Merge der Energie-Ebene. Anders als {@link mergeFeatures} (first-wins, KRITIS) gewinnt die neuere
 * Fassung an derselben Koordinate: nach einem Teilausfall des MaStR-Teils kommt dieselbe Anlage
 * später als `osm+mastr` mit amtlichen Angaben zurück.
 *
 * Danach fallen reine `mastr`-Punkte weg, deren `mastr_nummer` ein `osm+mastr`-Punkt in seinen
 * `mastr_nummern` führt — sonst stünde die Anlage doppelt (an verschiedenen Koordinaten). Die
 * Bereinigung läuft über die ganze Sammlung, damit die Eintreffreihenfolge das Ergebnis nicht
 * ändert.
 *
 * Mutiert `sammlung`; true bei Änderung. Eine inhaltsgleiche Fassung ist keine Änderung, sonst
 * liefe jeder Refetch als neues Objekt durch die Karte.
 */
export function mergeEnergieFeatures(
  sammlung: Map<string, Feature>,
  neue: Feature[],
  max: number,
): boolean {
  let geaendert = false;
  for (const f of neue) {
    const key = koordinatenSchluessel(f);
    const alt = sammlung.get(key);
    if (alt !== undefined && JSON.stringify(alt) === JSON.stringify(f)) continue;
    // `Map.set` auf einen vorhandenen Schlüssel behält dessen Position — die Kappung unten bleibt
    // an der ersten Sichtung ausgerichtet.
    sammlung.set(key, f);
    geaendert = true;
  }

  const zugeordnet = new Set<string>();
  for (const f of sammlung.values()) {
    if (herkunftVon(f) !== 'osm+mastr') continue;
    const nummern = f.properties?.mastr_nummern;
    if (typeof nummern !== 'string') continue;
    for (const n of nummern.split(',')) {
      const t = n.trim();
      if (t) zugeordnet.add(t);
    }
  }
  if (zugeordnet.size > 0) {
    for (const [key, f] of sammlung) {
      const nummer = f.properties?.mastr_nummer;
      if (herkunftVon(f) === 'mastr' && typeof nummer === 'string' && zugeordnet.has(nummer)) {
        sammlung.delete(key);
        geaendert = true;
      }
    }
  }

  if (geaendert) {
    while (sammlung.size > max) {
      const aeltester = sammlung.keys().next().value;
      if (aeltester === undefined) break;
      sammlung.delete(aeltester);
    }
  }
  return geaendert;
}

/** Trenner der Nennungsteile in der `attribution` einer Antwort (design.md, Entscheidung 5). */
export const NENNUNG_TRENNER = ' · ';

/**
 * Quellennennung der Energie-Ebene aus der gezeichneten Sammlung, nicht aus der letzten Antwort:
 * die Sammlung akkumuliert über Ausschnitte, und die Lizenz verlangt die dl-de/by-2-0-Nennung für
 * jeden gezeigten MaStR-Punkt.
 *
 * Ein Teil mit „OpenStreetMap" bleibt, solange ein Punkt mit `osm` gesammelt ist, einer mit
 * „Marktstammdatenregister" entsprechend für `mastr`; ein anderer Teil bleibt, solange überhaupt
 * ein Punkt gezeigt wird. Ein Punkt ohne Herkunft trägt beide. Rein.
 */
export function energieNennung(teile: readonly string[], features: readonly Feature[]): string[] {
  if (features.length === 0) return [];
  let osm = false;
  let mastr = false;
  for (const f of features) {
    const h = herkunftVon(f);
    // Ohne Herkunft beide Nennungen: eine überzählige schadet nicht, eine fehlende verletzt die
    // Lizenz.
    if (!h || h.includes('osm')) osm = true;
    if (!h || h.includes('mastr')) mastr = true;
  }
  return teile.filter((t) => {
    if (t.includes('OpenStreetMap')) return osm;
    if (t.includes('Marktstammdatenregister')) return mastr;
    return true;
  });
}
