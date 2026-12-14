import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
// Namespace-Import: maplibre-gl ab 6 ist ESM ohne Default-Export. Kein named-Import der Klassen:
// `Map` beschattete den globalen `Map`, den die Zeichen-Registry als
// `useRef<Map<string, Drawing>>` nutzt. `import * as ns, { type X }` ist kein gültiges ES,
// daher zwei Zeilen.
import * as maplibregl from 'maplibre-gl';
import type { StyleSpecification, GeoJSONSource } from 'maplibre-gl';
// Worker-URL vor der ersten Map (Begründung in `maplibreWorker.ts`).
import './maplibreWorker';
import type { Drawing } from '@einsatzzeichen/schema';
import 'maplibre-gl/dist/maplibre-gl.css';

import type { KarteMarker } from './marker';
import {
  baueMarkerFc,
  baueEinsatzortFc,
  reAnlegenMarker,
  pinneMarkerLayerNachOben,
  CLUSTER_QUELLEN,
  clusterSchluessel,
  MARKER_CLUSTER_QUELLE,
  MARKER_KLICK_LAYER,
  PERSONEN_CLUSTER_KLICK_LAYER,
  PERSONEN_CLUSTER_QUELLE,
  SPIDER_KLICK_LAYER,
  setzeSpiderDaten,
  type MarkerFeatureCollection,
  type MarkerProps,
} from './markerLayer';
import {
  aktualisiereSpiderBlaetter,
  baueSpiderFc,
  nurInhaltGeaendert,
  SPIDER_CAP,
  type SpiderProjektor,
} from './spiderfy';
import { baueZeichenRegistry, kartenPixelRatio, ZEICHEN_KARTEN_PX } from './markerIcons';
import { beobachtePixeldichte, rastereZeichenNeu, zeichneKartenZeichen } from './zeichenDichte';
import { baueClusterDonut, donutBild, setzeHuelleDurchlaessig } from './clusterDonut';
import { nimmKartenbildAuf, type KartenAufnahme } from './kartenAufnahme';
import { KARTE_NICHT_DARSTELLBAR, wennDarstellbar } from './kartenGrafik';
import type { GeoJsonPolygon, GeoJsonGeometry, GeoPunkt } from './geo';
import { werteFachebenenKlickAus } from './geo';
import { createZeichnung, type Zeichnung, type ZeichenModus, type ZeichenStand } from './zeichnen';
import { createMessung, type MessZeichnung } from './messZeichnung';
import {
  entferneKreisVorschau,
  erzeugeKreisGriff,
  sorgeFuerKreisVorschau,
  type KreisGriff,
  type KreisVorschau,
} from './kreisVorschau';
import {
  entferneBearbeitungsVorschau,
  erzeugeBearbeitungsGriffe,
  sorgeFuerBearbeitungsVorschau,
  type BearbeitungsGriffe,
  type BearbeitungsVorschau,
} from './zonenBearbeitungKarte';
import type { BearbeitungsAktion } from './zonenBearbeitung';
import type { MessForm, MessGeometrie } from './messung';
import { wendeKartenDatenAn } from './kartenDaten';
import { absolutiereProxyAnfrage, type KartenTheme } from './basemapStil';
import { registriereOnlineStilProtokoll } from './onlineStilProtokoll';
import { neuerStilFehlerWaechter } from './stilFehlerWaechter';
import { kartenbildResolver } from './kartenbildResolver';
import {
  baueFlaechenFc,
  baueZonenFc,
  zonenZeichenQuellen,
  planeReAnlegenNachStyle,
  sorgeFuerAbschnittLayer,
  sorgeFuerZonenLayer,
  type AbschnittFlaeche,
  type FlaechenFeatureCollection,
  type ZonenFeatureCollection,
  type ZoneFeature,
  type AktiveFachebene,
} from './kartenLayer';
import {
  sorgeFuerFachebeneLayer,
  setzeFachebeneDaten,
  entferneFachebeneLayer,
  fachebeneClickLayerIds,
  fachebeneSourceId,
  entscheideFachebeneKlick,
  type FachebeneKlickZiel,
} from './fachebenenLayer';
import {
  entferneFremdebeneLayer,
  bildAnker,
  fremdebeneClickLayerIds,
  fremdebeneIdVon,
  sorgeFuerFremdebeneLayer,
  type AktiveFremdebene,
} from './fremdebenenLayer';
import {
  ABSCHNITT_KLICK_LAYER,
  ZONEN_KLICK_LAYER,
  entscheideKlickziel,
  istOrtsziel,
  ordneKlickebene,
  type Flaechenziel,
  type Klickziel,
} from './klickziel';
import { fachebeneQuelleVon, flaechenKennung } from './flaechenwahl';
import FlaechenwahlMenue from './FlaechenwahlMenue';
import PunktankerMenue, { type PunktankerMenueProps } from '../../components/PunktankerMenue';
import { erzeugeNachklickRiegel } from '../../components/nachklickRiegel';
import { synchronisiereBildLayer, entferneBildLayer, type BildOverlay } from './bildLayer';
import { synchronisiereCopernicusBilder } from './copernicusBildLayer';
import { copernicusBilder } from './fachebenen';
import { BILDER_DECKKRAFT_VORGABE } from './useFachebenen';
import { eckenInitialPixel, type Punkt } from './bildGeometrie';
import { erzeugeBildHandles, type BildHandles } from './bildHandles';
import type { GriffKontext, GriffModus, KantenAus } from './bildGriffe';
import type { Ecken } from '../../api/kartenbilder';
import { BBOX_MIN_ZOOM } from './fachebenen';
import type { FachebeneQuelle } from '../../api/fachebenen';
import { PUNKT_ZOOM, type StartAnsicht } from './startAnsicht';
import { escGehoertOverlay } from './zeichnenEsc';
import { zonenPlakette } from './plakette';
import { useRollen } from '../../components/instrument/rollenwerte';
import { UEBERLAGERUNG_RAND, kartenKnopfBreite } from './KartenUeberlagerung';
import { eigenpositionFc, sorgeFuerEigenpositionLayer } from './eigenpositionLayer';
import { sorgeFuerSuchnadelLayer, suchnadelFc } from './suchnadelLayer';
import type { GefundenerOrt } from '../../anzeige/ortssuche';
import type { Eigenposition } from './useEigenposition';
import {
  AUTOMATISCH,
  BEDIENUNG,
  anflugZoom,
  fliegeEigenpositionAn,
  nachfuehrVersatz,
  hoereAufBedienung,
} from './kamera';
import { fokussiereRahmen, stelleKameraHer, type KameraStand } from './fokusKamera';
import type { Rahmen } from './abschnittFokus';

/** Ein Aufruf von `transformRequest`: was MapLibre wollte (`ein`) und was es bekam (`aus`). */
interface KartenAnfrage {
  ein: string;
  aus: string;
}
/**
 * Obergrenze des DEV-Mitschnitts — eine offene Karte holt Kacheln im Sekundentakt. 40 reichen: die
 * Zusicherungen prüfen den ersten Lauf.
 */
const ANFRAGEN_DECKEL = 40;

/**
 * Rand, innerhalb dessen ein per Tipp gewählter Marker nach dem Öffnen der Leiste sichtbar
 * bleiben muss (LLH-1751, Review): halbe Trefferzone im Handschuh plus Luft.
 */
const NACHFUEHR_RAND = 48;

/** Luft zwischen nachgeführtem Marker und Knopfblock (LLH-1751, Review). */
const NACHFUEHR_LUFT = 24;

const KARTENRAND_PX = 60; // Rand des Kartenausschnitts, kein Layoutabstand (Abstandsraster)

/** So lange nach einem Marker-Tipp wartet das Nachführen auf das `resize` der aufgehenden Leiste. */
const NACHFUEHR_FRIST_MS = 1000;

/**
 * `transformRequest` der Karte — plus DEV-Mitschnitt unter `window.__lfhKartenAnfragen`.
 *
 * Die Absolutierung der root-relativen Proxy-URLs ist vom Netz aus nicht beobachtbar: maplibre
 * fetcht im Worker über `new Request(url)` und löst gegen `self.location` des Worker-Skripts auf,
 * das bei uns same-origin liegt. Tragend ist sie trotzdem: bei cross-origin Worker-URL baut
 * maplibre den Worker aus einem Blob, dessen `self.location` opak ist — „Failed to parse URL"
 * (LFH-182). Wer Assets auf ein CDN legt, fällt ohne diese Zeile hinein.
 *
 * Der Mitschnitt ist deshalb die einzige Stelle, an der „läuft der Seam?" widerlegbar ist. Im
 * Prod-Build fällt der Zweig heraus (`import.meta.env.DEV` ist `false`).
 */
function transformiereKartenAnfrage(url: string): { url: string } {
  const ergebnis = absolutiereProxyAnfrage(url);
  if (import.meta.env.DEV) {
    const w = window as unknown as { __lfhKartenAnfragen?: KartenAnfrage[] };
    const liste = (w.__lfhKartenAnfragen ??= []);
    if (liste.length < ANFRAGEN_DECKEL) liste.push({ ein: url, aus: ergebnis.url });
  }
  return ergebnis;
}

/**
 * DEV-Mitschnitt der MapLibre-`error`-Events unter `window.__lfhKartenFehler` (LFH-781). Mit einem
 * eigenen `error`-Hörer schreibt MapLibre nichts mehr in die Konsole: ein Sprite- oder Quellenfehler
 * bliebe für jeden Browser-Test unsichtbar. Kachel-Fehler bleiben draußen, sie sind Netzlage.
 */
function schneideKartenFehlerMit(e: { error?: { message?: string }; tile?: unknown }) {
  if (!import.meta.env.DEV || e.tile !== undefined) return;
  const w = window as unknown as { __lfhKartenFehler?: string[] };
  const liste = (w.__lfhKartenFehler ??= []);
  if (liste.length < ANFRAGEN_DECKEL) liste.push(e.error?.message ?? String(e.error));
}

// Re-Export: LagekartePage importiert ZoneFeature aus Kartenflaeche.
export type { ZoneFeature };

/** Eine Stelle der Karte, an der das Kontextmenü geöffnet wurde (LFH-776). */
export interface KartenKontextPunkt {
  lng: number;
  lat: number;
  /** Rechtsklick oder langer Druck — die Schnellwahl am Punkt fokussiert ihr Suchfeld nur bei Maus. */
  quelle: 'maus' | 'touch';
}

/** Die Stelle in Pixeln, ab der Ecke der Karte (Bezugsrahmen der Hülle). */
export interface KartenKontextAnker {
  x: number;
  y: number;
  /** Größe der Karte beim Druck: wohin die Fläche an der Stelle passt. */
  breite: number;
  hoehe: number;
}

/** Kontextmenü an der Kartenstelle (LFH-776, Spec `lagekarte-kontextmenue`). */
export interface KartenKontextmenue {
  /** Kopf und Einträge für die Stelle; die Rechte prüft die Ableitung beim Aufrufer. */
  inhalt: (punkt: KartenKontextPunkt) => {
    kopf: PunktankerMenueProps['kopf'];
    items: PunktankerMenueProps['items'];
  };
  onWaehlen: (key: string, punkt: KartenKontextPunkt) => void;
  /**
   * Schnellwahl am Punkt (LLH-2576, Tür B): gesetzt, öffnet der lange Druck oder Rechtsklick statt
   * des Menüs die Fläche des Aufrufers, die ihre Einträge mitträgt. `schliessen` kommt bei jeder
   * Kartenbewegung, wie beim Menü: die Fläche steht in Pixeln an der Stelle.
   */
  ort?: {
    oeffnen: (punkt: KartenKontextPunkt, anker: KartenKontextAnker) => void;
    schliessen: () => void;
  };
}

export interface KartenflaecheProps {
  style: StyleSpecification | string;
  markers: KarteMarker[];
  /** Karten-Klick (z. B. zum Platzieren) — liefert geklickte Koordinate. */
  onKarteKlick?: (lngLat: { lng: number; lat: number }) => void;
  /** Marker-Klick → Inspector öffnen. */
  onMarkerKlick?: (schluessel: string) => void;
  /**
   * Beim Setzen sanft hinfliegen, nur heran, nie heraus (`anflugZoom`). Zählt als Bedienung
   * (`onBedienung`): die Seite setzt es nur auf eine Handlung hin (Listentreffer, Deeplink,
   * Ortssuche); ein Tipp auf einen Marker setzt es nicht (LLH-1751).
   */
  flyToZiel?: { lng: number; lat: number } | null;
  /**
   * Ziel eines Marker-Tipps (LLH-1751, Review): kein Anflug. Liegt es nach dem Öffnen der Leiste
   * außerhalb des Bildes, schiebt die Karte es gerade so weit herein (`nachfuehrVersatz`), der Zoom
   * bleibt. Je Tipp ein neues Objekt.
   */
  sichtZiel?: { lng: number; lat: number } | null;
  /**
   * Erster Anflug der Eigenposition (LFH-766): rahmt den Genauigkeitskreis ein, höchstens bis
   * `ANFLUG_ZOOM`. Je Anflug ein neues Objekt. Keine Bedienung — er sperrt sich nicht selbst.
   */
  eigenpositionAnflug?: Eigenposition | null;
  /**
   * Die Einsatzkraft hat die Kamera bewegt: Geste, Rad, Tastatur oder ein Bedienweg der Karte
   * (Zoom-Knöpfe, Nordung, Bild einpassen, Bündel-Tipp, `flyToZiel`). Automatische Bewegungen
   * (Startansicht, Eigenpositions-Anflug, Größenänderung) melden nicht (`kamera.ts`).
   */
  onBedienung?: () => void;
  /**
   * Startansicht aus den Einsatzdaten (`startAnsicht.ts`) oder den Zeichnungen der Karte ohne
   * Einsatz (`karte/zeichnungsStart.ts`). `undefined` = noch nicht entschieden, `null` = nichts
   * verortet, Übersicht behalten. Greift genau einmal je Karte: danach gehört der Ausschnitt der
   * Bedienung. Eine frühere Bedienung (Geste, Rad, Tastatur, Bedienweg; LLH-2594), ein früherer
   * `flyToZiel` (Deeplink) oder Eigenpositions-Anflug (`eigenpositionAnflug`) verbraucht sie
   * ebenfalls.
   */
  startAnsicht?: StartAnsicht | null;
  /**
   * Helligkeit der gezeichneten Grundlage (`grundlageTheme`, LLH-1486). Auf dunkler Grundlage
   * tragen alle Zeichen die Hinterlegung des Render-Themes `dark` (LLH-1141, `markerIconKey`);
   * ohne Angabe hell.
   */
  kartenTheme?: KartenTheme;
  /** Style-Ladefehler (online nicht erreichbar) → Page stuft ab. */
  onStyleFehler?: () => void;
  /** Config-autoritative Pflicht-Attribution des aktiven Online-Views (null = keine). */
  attribution?: string | null;
  /**
   * Abschnittsflächen als Polygone rendern (Befehlsstellen-Marker laufen über `markers`); im Fokus
   * auf einen Abschnitt tragen fremde `gedaempft` (LLH-1057).
   */
  flaechen?: readonly AbschnittFlaeche[];
  /** Polygon-Zeichenmodus aktiv. */
  zeichnen?: boolean;
  /** Callback nach abgeschlossenem Zeichnen einer Fläche. */
  onFlaecheGezeichnet?: (polygon: GeoJsonPolygon) => void;
  /** Klick auf eine Abschnittsfläche → Inspector. */
  onFlaecheKlick?: (id: number) => void;
  /** Gefahren-/Absperrzonen (Flächen + Linien) mit aufgelöstem Stil. */
  zonen?: ZoneFeature[];
  /** Zonen-Zeichenmodus (Polygon/Linie) aktiv. */
  zoneZeichnen?: ZeichenModus | null;
  /**
   * Steigt bei jedem Zonen-Zeichnen-Start; erzwingt ein Re-Fire des Effekts auch bei gleichem
   * Modus, damit `starten()` einen offenen Entwurf verwirft.
   */
  zoneZeichnenNonce?: number;
  /** Callback nach abgeschlossenem Zeichnen einer Zone. */
  onZoneGezeichnet?: (geometrie: GeoJsonGeometry) => void;
  /**
   * Stand der laufenden Abschnitts-/Zonen-Figur: Punktzahl, „Abschließen" frei, „Letzten Punkt
   * zurück" frei. Gemeldet bei jeder Änderung.
   */
  onZeichnenStandAenderung?: (stand: ZeichenStand) => void;
  /** Klick auf eine Zone → Inspector. */
  onZoneKlick?: (id: number) => void;
  /**
   * Liegen am Tipppunkt mehrere Flächen, öffnet sich ein Auswahlmenü (LFH-812). Aus in einem
   * exklusiven Modus (Zeichnen, Messen, Platzieren) — dort gehört der Tipp dem Modus. Vorgabe aus.
   */
  flaechenwahl?: boolean;
  /**
   * Kreis um einen Punkt (LLH-1043): Vorschau des laufenden Kreises samt Radius-Griff; `null` =
   * kein Kreis-Modus. Gezeichnet wird ohne terra-draw (`kreisVorschau.ts`).
   */
  kreis?: KreisVorschau | null;
  /** Radius aus dem Griff, laufend (`fertig = false`) und am Ende des Zugs. */
  onKreisRadius?: (radiusM: number, fertig: boolean) => void;
  /** Mitte aus dem Mittengriff (LLH-1344), laufend und am Ende des Zugs; ohne ihn kein Mittengriff. */
  onKreisMitte?: (mitte: GeoPunkt, fertig: boolean) => void;
  /**
   * Punktweise Bearbeitung einer Zone (LLH-1344): Vorschau samt Griffen; `null` = keine
   * Bearbeitung. Gezeichnet ohne terra-draw (`zonenBearbeitungKarte.ts`).
   */
  bearbeitung?: BearbeitungsVorschau | null;
  /** Aktion eines Griffs (verschieben, einfügen, wählen). */
  onBearbeitung?: (a: BearbeitungsAktion) => void;
  /** Messwerkzeug: aktive Form oder `null`. */
  messen?: MessForm | null;
  /**
   * Erster Punkt der Messung („Messen ab hier“, LFH-776); gesetzt wird er einmal je `nr`, direkt
   * nach dem Start der Messung.
   */
  messStart?: { lng: number; lat: number; nr: number } | null;
  /**
   * Kontextmenü an der Kartenstelle per Rechtsklick oder langem Druck (LFH-776). `null` sperrt es —
   * in einem exklusiven Modus gehört die Karte dem Modus. Vorgabe gesperrt.
   */
  kontextmenue?: KartenKontextmenue | null;
  /** Laufender bzw. abgeschlossener Messentwurf; `null` = nichts gesetzt. */
  onMessung?: (geometrie: MessGeometrie | null, fertig: boolean) => void;
  /** Aktive Fachebenen mit Daten (externe Overlays). */
  fachebenen?: AktiveFachebene[];
  /** Bild-Hintergründe (Overlays über der Basemap, unter Abschnitten/Zonen/Markern). */
  bilder?: BildOverlay[];
  /** Sichtbare Fremdebenen mit Daten (LLH-2099): über den Bildern, unter den eigenen Lagen. */
  fremdebenen?: AktiveFremdebene[];
  /** Klick auf ein Objekt einer Fremdebene → Properties (`name`, `description`) und Ebene. */
  /** `index` = MapLibre-`id` des Merkmals, dank `generateId` der Index in den Daten der Ebene. */
  onFremdebeneKlick?: (
    properties: Record<string, unknown>,
    ebeneId: number,
    index: number | undefined,
  ) => void;
  /** Karten-Viewport (west,sued,ost,nord) nach Bewegung — für bbox-abhängige Ebenen. */
  onBboxAenderung?: (bbox: string) => void;
  /** Aktueller Zoom nach Bewegung — für „näher heranzoomen"-Hinweise bbox-abhängiger Ebenen. */
  onZoomAenderung?: (zoom: number) => void;
  /**
   * Klick auf ein Fachebenen-Objekt → Properties + Quelle + volle, ungeclippte Geometrie aus der
   * geladenen FeatureCollection.
   */
  onFachebeneKlick?: (
    properties: Record<string, unknown>,
    quelle: FachebeneQuelle,
    geometrie?: { type: string; coordinates: unknown } | null,
  ) => void;
  /** Aktiv zu platzierendes Bild (null = kein Platzier-Modus). Zeigt Mittelpunkt-Drag-Handle. */
  platzierBild?: { id: number; ecken: Ecken } | null;
  /** Callback, wenn Platzier-Geometrie per Drag verändert wurde. */
  onPlatzierGeometrie?: (ecken: Ecken) => void;
  /**
   * Welche Griffsorte im Platzier-Modus scharf ist, Vorgabe `groesse` (Ecken und Kanten). Alle zehn
   * Griffe in Fingergröße lägen auf einem kleinen Bild übereinander.
   */
  griffModus?: GriffModus;
  /** Meldet, wie viele Kanten die Griffe mangels Platz ausblenden (LFH-764, `scharfeGriffe`). */
  onGriffStand?: (stand: { kantenAus: KantenAus }) => void;
  /** Zeigerlage über der Karte (Koordinatenanzeige); `null`, sobald er die Karte verlässt. */
  onZeigerLage?: (lage: { lat: number; lon: number } | null) => void;
  /**
   * Meldet, ob ein Bündel aufgefächert ist: `true`, sobald die Blätter stehen, `false` beim
   * Zuklappen. Ein Wechsel A→B meldet kein Zwischen-`false`. Die Betroffenen-Karte hält daran ihre
   * Schleuse (LFH-668, Touch-Fall).
   */
  onSpiderOffen?: (offen: boolean) => void;
  /**
   * Ziel-Element der Maßstabsleiste. MapLibres `ScaleControl` hinge sonst absolut in seiner Ecke,
   * genau dort, wo `KartenFuss` die Bänder im Fluss stapelt — deshalb über `onAdd`/`onRemove` in
   * ein Band des Fußes gehängt.
   */
  massstabZiel?: HTMLElement | null;
  /**
   * Eigener Gerätestandort als Punkt mit Genauigkeitskreis; `null` = aus. Nur Darstellung — das
   * Anfliegen übernimmt die Seite über `eigenpositionAnflug`.
   */
  eigenposition?: Eigenposition | null;
  /**
   * Suchnadel der Ortssuche (LFH-638); `null` = keine. Nur Darstellung, kein Klickziel — das
   * Anfliegen übernimmt die Seite über `flyToZiel`, die Beschriftung der Fuß.
   */
  suchnadel?: GefundenerOrt | null;
}

/** Imperative Karten-API für die Page: Upload-Platzierung + Auf-Bild-Zentrieren. */
export interface KartenHandle {
  /**
   * Initiale Bild-Ecken für einen Upload: achsenparalleles Rechteck mittig im Viewport, Breite ~50
   * % der kürzeren Kante, Seitenverhältnis `ar`.
   */
  initialeEckenFuerBild(ar: number): Ecken | null;
  /** Karte auf die Bild-Ecken einpassen (fitBounds). */
  zentriereAufEcken(ecken: Ecken): void;
  /** Aktives Zonen-Zeichnen abschließen (native Finish-Geste). No-op, wenn nicht aktiv. */
  zoneAbschliessen(): boolean;
  /** Aktives Abschnitt-Zeichnen abschließen. No-op, wenn nicht aktiv. */
  abschnittAbschliessen(): boolean;
  /** Zuletzt gesetzten Punkt der laufenden Figur zurücknehmen; false ohne Punkt. */
  punktZurueck(): boolean;
  /** Angefangene Figur verwerfen, im Zeichenmodus bleiben (erste Esc-Stufe). */
  zeichnungVerwerfen(): void;
  /**
   * Einen laufenden Zug an Kreis- oder Bearbeitungsgriffen beenden, ohne ihn zu melden (erste
   * Esc-Stufe, LLH-1891). No-op ohne Griffe.
   */
  zugBeenden(): void;
  /** Laufende Messung abschließen; false bei zu wenigen Punkten. */
  messungAbschliessen(): boolean;
  /** Messung verwerfen und in derselben Form neu beginnen. */
  neuMessen(): void;
  /** Eine Zoomstufe hinein/heraus — die Knöpfe der Überlagerung ersetzen `NavigationControl`. */
  zoomRein(): void;
  zoomRaus(): void;
  /** Drehung und Neigung zurücksetzen (Nordung) — der Kompass des alten `NavigationControl`. */
  nachNorden(): void;
  /** Ein aufgefächertes Bündel einklappen (meldet `onSpiderOffen(false)`); sonst nichts. */
  klappeSpiderEin(): void;
  /**
   * Den aktuellen Ausschnitt als PNG aufnehmen, samt Bündel-Donuts (Lageplan, LLH-1051);
   * `null` ohne Karte oder wenn die Leinwand kein Bild hergibt.
   */
  nimmBildAuf(): Promise<KartenAufnahme | null>;
  /**
   * Kann die Fläche zeichnen? Falsch nur, wenn das Gerät keine Kartengrafik hat (LLH-1353,
   * `kartenGrafik.ts`): dann steht an Stelle der Karte ihr Zustand, und ein Lageplan nennt ihn.
   */
  isDarstellbar(): boolean;
  /**
   * Fokus auf einen Abschnitt (LLH-1057): den Rahmen einpassen (Bedienung, verbraucht die
   * Startansicht wie `flyToZiel`). Gibt die Kamera davor zurück, ohne Karte `null`.
   */
  fokussiere(rahmen: Rahmen): KameraStand | null;
  /** „Fokus aufheben“: zurück auf die Kamera vor dem Fokus. */
  stelleKameraHer(stand: KameraStand): void;
}

/** Eigenschaften des Clusters, den ein DOM-Donut zeigt — für die Aufnahme des Lageplans. */
const clusterMerkmale = new WeakMap<maplibregl.Marker, Record<string, unknown>>();

const klickzielJeTipp = new WeakMap<Event, Klickziel<maplibregl.MapGeoJSONFeature> | null>();

/**
 * Wem ein Tipp gehört (LFH-764, `klickziel.ts`). Jeder Klick-Hörer der Karte fragt hier und handelt
 * nur als Gewinner — sonst wählte derselbe Tipp Marker UND Zone aus, oder `easeTo` ins KRITIS-Bündel
 * liefe gegen `flyTo` zum Marker daneben. Gefragt wird über ALLE vorhandenen Klickebenen, einmal je
 * Tipp: die Hörer eines Tipps teilen über das Originalereignis dasselbe Urteil.
 */
/**
 * Rasterebenen der Fachebenen (heute nur die Copernicus-Satellitenbilder, LLH-2021) abgleichen;
 * ohne aktive Rasterebene räumt der Abgleich ab.
 */
function wendeRasterFachebenenAn(map: maplibregl.Map, aktiv: AktiveFachebene[]) {
  const raster = aktiv.find((f) => f.def.darstellung === 'raster');
  synchronisiereCopernicusBilder(
    map,
    raster ? copernicusBilder(raster.daten) : [],
    raster?.deckkraft ?? BILDER_DECKKRAFT_VORGABE,
  );
}

function klickzielAm(map: maplibregl.Map, e: maplibregl.MapMouseEvent) {
  const schon = klickzielJeTipp.get(e.originalEvent);
  if (schon !== undefined) return schon;
  const layers = map.getLayersOrder().filter((id) => ordneKlickebene(id) !== null);
  const ziel = layers.length
    ? entscheideKlickziel(map.queryRenderedFeatures(e.point, { layers }), e.point, (ll) =>
        map.project(ll),
      )
    : null;
  klickzielJeTipp.set(e.originalEvent, ziel);
  return ziel;
}

const Kartenflaeche = forwardRef<KartenHandle, KartenflaecheProps>(function Kartenflaeche(
  {
    style,
    markers,
    onKarteKlick,
    onMarkerKlick,
    flyToZiel,
    sichtZiel,
    eigenpositionAnflug,
    onBedienung,
    onStyleFehler,
    attribution,
    flaechen,
    zeichnen,
    onFlaecheGezeichnet,
    onFlaecheKlick,
    zonen,
    zoneZeichnen,
    zoneZeichnenNonce,
    onZoneGezeichnet,
    onZoneKlick,
    flaechenwahl = false,
    messen,
    messStart = null,
    kreis = null,
    onKreisRadius,
    onKreisMitte,
    bearbeitung = null,
    onBearbeitung,
    kontextmenue = null,
    onMessung,
    onZeichnenStandAenderung,
    eigenposition,
    suchnadel,
    fachebenen,
    onBboxAenderung,
    onZoomAenderung,
    onFachebeneKlick,
    bilder,
    fremdebenen,
    onFremdebeneKlick,
    platzierBild,
    onPlatzierGeometrie,
    griffModus,
    onGriffStand,
    onZeigerLage,
    onSpiderOffen,
    massstabZiel,
    startAnsicht,
    kartenTheme = 'light',
  },
  ref,
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  // Ohne Kartengrafik entsteht keine Karte (LLH-1353): der Zustand ersetzt sie, der Handle liest
  // den Ref (stabil, ohne Neuaufbau des Handles).
  const [nichtDarstellbar, setNichtDarstellbar] = useState(false);
  const nichtDarstellbarRef = useRef(false);
  // Namensplaketten der Marker in den Rollen des aktiven Modus — dieselbe Plakette wie an den
  // Zonen. `rollen` ist eine Paletten-Konstante, also stabil.
  const { rollen, token } = useRollen();
  const markerPlakette = useMemo(() => zonenPlakette(rollen), [rollen]);
  // Aktuelle Marker-Daten als FeatureCollections; nach setStyle re-angelegt (analog flaechenDatenRef).
  const markerDatenRef = useRef<MarkerFeatureCollection>({
    type: 'FeatureCollection',
    features: [],
  });
  // Der zuletzt tatsächlich per `setData` eingespielte Stand: `wendeKartenDatenAn` kann vertagen,
  // und ein Spider kann im Fenster dazwischen aufgehen (LFH-668, Review).
  const markerAngewandtRef = useRef<MarkerFeatureCollection>(markerDatenRef.current);
  const einsatzortDatenRef = useRef<MarkerFeatureCollection>({
    type: 'FeatureCollection',
    features: [],
  });
  // Eigenposition: zuletzt gezeichnete Daten + Farbe, nach setStyle re-angelegt.
  const eigenpositionRef = useRef({ daten: eigenpositionFc(null), farbe: rollen.bedien });
  // Suchnadel (LFH-638): wie die Eigenposition nach setStyle re-angelegt, unter ihr.
  const suchnadelRef = useRef({ daten: suchnadelFc(null), farbe: rollen.bedien });
  // Image-Key → Zeichenquelle; der Bild-Resolver (`kartenbildResolver.ts`) erzeugt daraus lazy die
  // Karten-Icons.
  const zeichenRegistryRef = useRef<Map<string, Drawing>>(new Map());
  // Cluster-DOM-Donut-Marker (`clusterSchluessel` → Marker): alle bekannten bzw. aktuell auf der
  // Karte. Nur für `marker-cluster` — Personen-Cluster sind WebGL-Layer, damit sie unter den
  // Kräften liegen.
  const clusterDomRef = useRef<Record<string, maplibregl.Marker>>({});
  const clusterDomOnScreenRef = useRef<Record<string, maplibregl.Marker>>({});
  // Offener Spider: Cluster-Schlüssel oder null. `spiderTokenRef` entwertet laufende
  // `getClusterLeaves` (schneller A→B-Wechsel darf nicht A's Leaves über B malen).
  const spiderOffenRef = useRef<string | null>(null);
  const spiderTokenRef = useRef(0);
  // Was der offene Spider zeigt — eine reine Inhaltsänderung schreibt die Blätter daraus neu, statt
  // zuzuklappen (LFH-668, D5).
  const spiderDatenRef = useRef<{
    leaves: MarkerFeatureCollection;
    legs: { type: 'FeatureCollection'; features: unknown[] };
  } | null>(null);
  const onSpiderOffenRef = useRef(onSpiderOffen);
  onSpiderOffenRef.current = onSpiderOffen;
  // Controller-Funktionen als Refs, damit Donut-Klickhandler und Effekte sie aufrufen können, ohne
  // neu zu binden.
  const oeffneSpiderRef = useRef<
    (
      quelle: (typeof CLUSTER_QUELLEN)[number],
      clusterId: number,
      center: [number, number],
      anzahl: number,
    ) => void
  >(() => {});
  const schliesseSpiderRef = useRef<() => void>(() => {});
  // Entscheidet, welches error-Event die Basemap abstuft: Kachel-Fehler nie, höchstens eine
  // Abstufung je angewandtem Style, nach dem Laden keine mehr.
  const stilWaechterRef = useRef(neuerStilFehlerWaechter());
  // Eigene AttributionControl, damit `customAttribution` je View gesetzt werden kann — bei Wechsel
  // entfernt und neu angelegt.
  const attribControlRef = useRef<maplibregl.AttributionControl | null>(null);
  // Aktuelle Flächendaten; nach setStyle ist die Source leer → re-Anlage liest hieraus.
  const flaechenDatenRef = useRef<FlaechenFeatureCollection>(baueFlaechenFc(flaechen));
  // Inhalt des zuletzt übernommenen Stands als Schlüssel: gleicher Inhalt → kein `setData`
  // (LFH-945). Leer bis zum ersten Lauf des Flächen-Effekts.
  const flaechenSchluesselRef = useRef<string | null>(null);
  // Aktuelle Zonendaten; analog flaechenDatenRef für die Re-Anlage nach setStyle.
  const zonenDatenRef = useRef<ZonenFeatureCollection>(baueZonenFc(zonen, kartenTheme));
  // Aktuelle Fachebenen; nach setStyle re-angelegt.
  const fachebenenRef = useRef<AktiveFachebene[]>(fachebenen ?? []);
  fachebenenRef.current = fachebenen ?? [];
  // Aktuelle Bild-Overlays; nach setStyle re-angelegt.
  const bilderRef = useRef<BildOverlay[]>([]);
  // Aktuelle Fremdebenen (LLH-2099); nach setStyle re-angelegt.
  const fremdebenenRef = useRef<AktiveFremdebene[]>(fremdebenen ?? []);
  fremdebenenRef.current = fremdebenen ?? [];
  const vorherigeFremdebenenRef = useRef<Set<number>>(new Set());
  const vorherigeBilderRef = useRef<Set<number>>(new Set());
  // Zuletzt angewandter Style: der Konstruktor wendet den initialen an, der [style]-Effekt reagiert
  // nur auf echte Wechsel (sonst lüde `diff: false` beim Mount alles neu).
  const angewandterStyleRef = useRef(style);
  // Zeichen-Controller (terra-draw) über Renders hinweg.
  const drawRef = useRef<Zeichnung | null>(null);
  // Eigener Zeichen-Controller für Zonen (Polygon ODER Linie).
  const zoneDrawRef = useRef<Zeichnung | null>(null);
  // Stabil halten, damit eine neue Identität den Draw nicht mitten im Zeichnen neu aufsetzt.
  const onFlaecheGezeichnetRef = useRef(onFlaecheGezeichnet);
  onFlaecheGezeichnetRef.current = onFlaecheGezeichnet;
  const onZoneGezeichnetRef = useRef(onZoneGezeichnet);
  onZoneGezeichnetRef.current = onZoneGezeichnet;
  const onZeichnenStandAenderungRef = useRef(onZeichnenStandAenderung);
  onZeichnenStandAenderungRef.current = onZeichnenStandAenderung;
  // Welcher Controller zeichnet, sagen die Props — der Handle fragt genau diesen (Zone vor
  // Abschnitt; beide zugleich lässt der Modus-Reducer nicht zu).
  const zeichnenArtRef = useRef({ zeichnen, zoneZeichnen });
  zeichnenArtRef.current = { zeichnen, zoneZeichnen };
  // Steht das Style-JSON? Wahr ab `style.load`, falsch ab jedem `setStyle`. NICHT
  // `map.isStyleLoaded()`: das wartet zusätzlich auf alle Kacheln, und danach käme kein
  // `style.load` mehr, auf das sich vertagen ließe (LFH-825).
  const stilJsonAngewandtRef = useRef(false);
  // Hat die Karte ihr einmaliges `load` gemeldet? Dort legt sie Abschnitte, Zonen und Fachebenen an.
  const karteGeladenRef = useRef(false);
  // Steht ein vertagter Zonen-Start aus? Genau einer: Nonce-Wechsel und Stilwechsel stapeln keine
  // weiteren Hörer, und ein `style.load` startet nicht zweimal.
  const zoneStartAnstehendRef = useRef(false);
  /**
   * Startet das Zonen-Zeichnen im DANN gewünschten Modus (nicht dem beim Vertagen), legt den
   * Controller bei Bedarf an. Nur Refs, deshalb stabil.
   */
  const starteZonenZeichnung = useRef((map: maplibregl.Map) => {
    const modus = zeichnenArtRef.current.zoneZeichnen;
    if (!modus) return;
    if (!zoneDrawRef.current) {
      zoneDrawRef.current = createZeichnung(
        map,
        (g) => onZoneGezeichnetRef.current?.(g),
        (stand) => onZeichnenStandAenderungRef.current?.(stand),
        'td-zone',
      );
    }
    zoneDrawRef.current.starten(modus);
  }).current;
  /**
   * Vertagt den Zonen-Start bis nach dem nächsten `style.load` UND dem Neuaufbau der App-Ebenen
   * (LFH-825, D6): terra-draw hängt seine `td-zone-*`-Ebenen beim Start oben an. Gestartet vor dem
   * Neuaufbau, lägen Zonen, Abschnitte und Marker darüber; danach liegt die Zeichnung wie beim
   * Start über das Paneel oben. Der Neuaufbau läuft am `load` der Karte (einmalig) bzw. im
   * Eintrag `stil-neuaufbau` von `planeReAnlegenNachStyle` — der Zonen-Start reiht sich dahinter ein.
   */
  const planeZonenStart = useRef((map: maplibregl.Map) => {
    if (zoneStartAnstehendRef.current) return;
    zoneStartAnstehendRef.current = true;
    const nachAufbau = () =>
      wendeKartenDatenAn(map, 'zonen-start', () => {
        zoneStartAnstehendRef.current = false;
        starteZonenZeichnung(map);
      });
    map.once('style.load', () => {
      if (karteGeladenRef.current) nachAufbau();
      else map.once('load', nachAufbau);
    });
  }).current;
  // Dritter Controller: Messen. Eigene Instanz, weil er bei jeder Änderung meldet statt erst beim
  // Abschluss (`messZeichnung.ts`).
  const messRef = useRef<MessZeichnung | null>(null);
  // Radius-Griff des Kreis-Modus (LLH-1043). Hier oben, weil der Karten-Effekt ihn vor
  // `map.remove()` abbaut (LFH-943).
  const kreisGriffRef = useRef<KreisGriff | null>(null);
  const kreisRef = useRef<KreisVorschau | null>(kreis);
  kreisRef.current = kreis;
  const onKreisRadiusRef = useRef(onKreisRadius);
  onKreisRadiusRef.current = onKreisRadius;
  const onKreisMitteRef = useRef(onKreisMitte);
  onKreisMitteRef.current = onKreisMitte;
  // Griffe der punktweisen Bearbeitung (LLH-1344); abgebaut wie der Kreisgriff vor `map.remove()`.
  const bearbeitungRef = useRef<BearbeitungsGriffe | null>(null);
  const bearbeitungVorschauRef = useRef<BearbeitungsVorschau | null>(bearbeitung);
  bearbeitungVorschauRef.current = bearbeitung;
  const onBearbeitungRef = useRef(onBearbeitung);
  onBearbeitungRef.current = onBearbeitung;
  // Bild-Manipulationsgriffe (Ecken/Drehen/Verschieben) im Platzier-Modus. Hier oben, weil der
  // Karten-Effekt sie vor `map.remove()` abbaut (LFH-943).
  const handlesRef = useRef<BildHandles | null>(null);
  const onMessungRef = useRef(onMessung);
  onMessungRef.current = onMessung;
  const messenRef = useRef(messen);
  messenRef.current = messen;

  // Imperative API für die Page: Upload-Platzierung und Auf-Bild-Zentrieren. Pixel-Raum via
  // project/unproject — exakt, ohne cos(lat)-Verzerrung.
  useImperativeHandle(ref, () => {
    const aktiveZeichnung = () =>
      zeichnenArtRef.current.zoneZeichnen
        ? zoneDrawRef.current
        : zeichnenArtRef.current.zeichnen
          ? drawRef.current
          : null;
    return {
      initialeEckenFuerBild(ar) {
        const map = mapRef.current;
        if (!map) return null;
        const el = map.getContainer();
        const mittePx: Punkt = [el.clientWidth / 2, el.clientHeight / 2];
        const breitePx = Math.min(el.clientWidth, el.clientHeight) * 0.5;
        const px = eckenInitialPixel(mittePx, breitePx, ar > 0 ? ar : 1);
        return px.map((p) => {
          const ll = map.unproject(p);
          return [ll.lng, ll.lat];
        }) as Ecken;
      },
      zentriereAufEcken(ecken) {
        const map = mapRef.current;
        if (!map) return;
        const b = new maplibregl.LngLatBounds();
        for (const e of ecken) b.extend(e as [number, number]);
        map.fitBounds(b, { padding: KARTENRAND_PX, maxZoom: 18, duration: 600 }, BEDIENUNG);
      },
      zoneAbschliessen() {
        return zoneDrawRef.current?.abschliessen() ?? false;
      },
      abschnittAbschliessen() {
        return drawRef.current?.abschliessen() ?? false;
      },
      punktZurueck() {
        return aktiveZeichnung()?.punktZurueck() ?? false;
      },
      zeichnungVerwerfen() {
        aktiveZeichnung()?.verwerfen();
      },
      zugBeenden() {
        kreisGriffRef.current?.zugBeenden();
        bearbeitungRef.current?.zugBeenden();
      },
      messungAbschliessen() {
        return messRef.current?.abschliessen() ?? false;
      },
      neuMessen() {
        const form = messenRef.current;
        if (form) messRef.current?.starten(form);
      },
      zoomRein() {
        mapRef.current?.zoomIn(undefined, BEDIENUNG);
      },
      zoomRaus() {
        mapRef.current?.zoomOut(undefined, BEDIENUNG);
      },
      nachNorden() {
        mapRef.current?.resetNorthPitch(undefined, BEDIENUNG);
      },
      klappeSpiderEin() {
        schliesseSpiderRef.current();
      },
      nimmBildAuf() {
        const map = mapRef.current;
        if (!map) return Promise.resolve(null);
        return nimmKartenbildAuf(map, () =>
          Object.values(clusterDomOnScreenRef.current).flatMap((m) => {
            const merkmale = clusterMerkmale.get(m);
            if (!merkmale) return [];
            const { x, y } = map.project(m.getLngLat());
            return [{ ...donutBild(merkmale), x, y }];
          }),
        );
      },
      isDarstellbar() {
        return !nichtDarstellbarRef.current;
      },
      fokussiere(rahmen) {
        const map = mapRef.current;
        if (!map) return null;
        // Wie ein Anflug: eine später entschiedene Startansicht zieht die Karte nicht weg.
        startAufKarteRef.current = map;
        return fokussiereRahmen(map, rahmen);
      },
      stelleKameraHer(stand) {
        const map = mapRef.current;
        if (map) stelleKameraHer(map, stand);
      },
    };
  }, []);

  // Karte einmalig erzeugen.
  useEffect(() => {
    if (!containerRef.current) return;
    // Mitschnitt vor dem Konstruktor leeren: `transformRequest` feuert schon für Style und Glyphs,
    // während `new maplibregl.Map` läuft. Sonst läse ein Test Einträge einer entfernten Karte.
    if (import.meta.env.DEV) {
      (window as unknown as { __lfhKartenAnfragen?: KartenAnfrage[] }).__lfhKartenAnfragen = [];
      (window as unknown as { __lfhKartenFehler?: string[] }).__lfhKartenFehler = [];
    }
    const optionen: maplibregl.MapOptions = {
      container: containerRef.current,
      style,
      center: [10.45, 51.16], // Mitte DE als neutraler Start
      zoom: 5,
      attributionControl: false,
      // maplibre 6 setzt hier per Vorgabe 4 — die effektive Kachel-maxzoom wäre dann
      // max(source.maxzoom, maxZoom-4), unsere Offline-Weltübersicht (maxzoom 6) würde für z7–18
      // client-seitig gesliced. Das ändert die Label-Platzierung und kostet auf Feldgeräten CPU und
      // Speicher. `undefined` stellt das v5-Verhalten her (der Konstruktor merged per Spread). Wer
      // Overscaling will, setzt eine Zahl und prüft die Beschriftung auf einem echten Gerät.
      zoomLevelsToOverscale: undefined,
      // Proxy-URLs (/api/map/proxy/…) sind root-relativ und scheitern in einem Blob-Worker ohne
      // Base — siehe `transformiereKartenAnfrage`.
      transformRequest: transformiereKartenAnfrage,
      // Eine Lagekarte bleibt Draufsicht (auch die Betroffenen-Karte): Drehen per Pinch bleibt,
      // „Nach Norden ausrichten" holt die Ausrichtung zurück; Kippen nicht. Zwei Angaben, gemessen
      // in `e2e/lagekarte-touch.spec.ts`: `touchPitch: false` schaltet die Zwei-Finger-Kippgeste ab
      // (ihr Erkenner schluckte sonst den Verschiebe-Zug), `maxPitch: 0` deckelt die Neigung und
      // schließt die übrigen Wege (Umschalt+↑), ohne das Drehen abzuschalten.
      touchPitch: false,
      maxPitch: 0,
    };
    // Ohne WebGL2 wirft der Konstruktor (LLH-1353): `wennDarstellbar` fängt nur diesen Wurf.
    // Online-Vektorstile laden über `lfh-stil://` (LLH-2248, Sprite absolut).
    registriereOnlineStilProtokoll(maplibregl);
    const map = wennDarstellbar(() => new maplibregl.Map(optionen));
    if (!map) {
      // Die Fläche zeigt den Zustand, die übrige Seite bleibt; alle Effekte und der Handle kommen
      // ohne Karte aus.
      nichtDarstellbarRef.current = true;
      setNichtDarstellbar(true);
      return;
    }
    // Kein `NavigationControl`: Zoom, Nordung und Zeichnen stehen im Knopfblock der Überlagerung.
    //
    // Das Fenster der Basemap-Abstufung schließt bei 'style.load', nicht bei 'load': 'load' wartet
    // auf alle sichtbaren Kacheln, 'style.load' feuert, sobald das Style-JSON angewandt ist — und
    // bei gescheitertem Style-Fetch gar nicht (dort kommt ein ErrorEvent).
    map.on('style.load', () => {
      stilJsonAngewandtRef.current = true;
      stilWaechterRef.current.stilGeladen();
    });
    if (import.meta.env.DEV) map.on('error', schneideKartenFehlerMit);
    map.on('load', () => {
      karteGeladenRef.current = true;
      sorgeFuerAbschnittLayer(map, flaechenDatenRef.current);
      sorgeFuerZonenLayer(map, zonenDatenRef.current);
      for (const fe of fachebenenRef.current) {
        if (fe.def.darstellung === 'raster') continue;
        sorgeFuerFachebeneLayer(map, fe.def, fe.daten, fe.farbe, fe.treffer);
      }
      synchronisiereBildLayer(map, bilderRef.current, bildAnker(map));
      for (const fr of fremdebenenRef.current) {
        sorgeFuerFremdebeneLayer(map, fr.id, fr.daten, fr.farbe);
      }
      wendeRasterFachebenenAn(map, fachebenenRef.current);
    });
    // Alle Kartenbilder (Plaketten, Fachobjekte, freie Zeichen) über den Resolver, NICHT über
    // `styleimagemissing` (LFH-841, Begründung in kartenbildResolver.ts). Zeichen synchron über
    // Canvas, in Bildschirmschärfe, alle gleich groß (der Statusring in markerLayer.ts ist auf
    // ZEICHEN_KARTEN_PX abgestimmt); freie Zeichen seit LFH-836 auf demselben Weg. Ob ein Bild mit
    // dem Render-Theme `dark` entsteht, sagt sein Schlüssel (LLH-1141, `zeichneKartenZeichen`).
    map.setMissingStyleImageResolver(
      kartenbildResolver(map, {
        zeichen: () => zeichenRegistryRef.current,
        zeichneEz: (id, drawing) =>
          zeichneKartenZeichen(map, id, drawing, {
            size: ZEICHEN_KARTEN_PX,
            pixelRatio: kartenPixelRatio(window.devicePixelRatio),
          }),
      }),
    );
    // Wechselt die Pixeldichte (anderer Monitor, Browser-Zoom), rastern die schon angelegten
    // Fachobjekt-Zeichen neu, sonst blieben sie bis zum nächsten Stilwechsel unscharf (LFH-842).
    // Nur bei einer anderen Rasterdichte: 1,25 → 1,5 bleibt bei 2.
    let zeichenDichte = kartenPixelRatio(window.devicePixelRatio);
    const pixeldichteAbmelden = beobachtePixeldichte(window, (dpr) => {
      const neu = kartenPixelRatio(dpr);
      if (neu === zeichenDichte) return;
      zeichenDichte = neu;
      rastereZeichenNeu(map, zeichenRegistryRef.current, neu);
    });
    mapRef.current = map;
    // Testhaken für den Browser-Smoke (e2e/lagekarte-smoke.spec.ts): die Karte lebt in WebGL, ein
    // toter Tile-Worker lässt das DOM unverändert, nur `map.loaded()` kippt. Im Prod-Build ist die
    // Zeile weg.
    if (import.meta.env.DEV) (window as unknown as { __lfhKarte?: unknown }).__lfhKarte = map;
    return () => {
      pixeldichteAbmelden();
      // Controller VOR `map.remove()` abbauen (`lagekarte/AGENTS.md`, „Zeichnen und Messen“,
      // LFH-943): React räumt die Effekte in Deklarationsreihenfolge, dieser Effekt steht vor denen
      // der Werkzeuge. Danach fehlte `map.style`, terra-draws `stop()` liefe über `clear()` in
      // `getSource(…).setData` auf undefined, und der Wurf bräche den Modulwechsel ab.
      drawRef.current?.zerstoeren();
      drawRef.current = null;
      zoneDrawRef.current?.zerstoeren();
      zoneDrawRef.current = null;
      messRef.current?.zerstoeren();
      messRef.current = null;
      handlesRef.current?.zerstoeren();
      handlesRef.current = null;
      kreisGriffRef.current?.zerstoeren();
      kreisGriffRef.current = null;
      bearbeitungRef.current?.zerstoeren();
      bearbeitungRef.current = null;
      map.remove(); // zerstört auch die AttributionControl
      mapRef.current = null;
      // Die Merker gehören zu DIESER Karte: eine neue (Remount, Fast Refresh) lädt ihren Style
      // erst noch, und ein Zonen-Start darauf liefe in „Style is not done loading“ (LFH-825).
      stilJsonAngewandtRef.current = false;
      karteGeladenRef.current = false;
      zoneStartAnstehendRef.current = false;
      // Eine neue Karte bekommt die Flächen auch bei gleichem Inhalt (LFH-945).
      flaechenSchluesselRef.current = null;
      // Testhaken mit abräumen: sonst zeigte er auf eine entfernte Map, und ein späterer Test wäre
      // grün, ohne dass eine Karte lief. (Unter StrictMode zeigt er danach korrekt auf die zweite
      // Instanz.)
      if (import.meta.env.DEV) {
        delete (window as unknown as { __lfhKarte?: unknown }).__lfhKarte;
        // Mitschnitt mit abräumen, aus demselben Grund.
        delete (window as unknown as { __lfhKartenAnfragen?: unknown }).__lfhKartenAnfragen;
        delete (window as unknown as { __lfhKartenFehler?: unknown }).__lfhKartenFehler;
      }
      // Ref nullen: sonst ruft der Attribution-Effekt nach StrictMode-Remount `removeControl` auf
      // der entfernten Map.
      attribControlRef.current = null;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Style wechseln (Basemap-Umschalter / Theme / Hydrierung der Ansicht). `stilAngewandt()` öffnet
  // das Abstufungsfenster bis zum `style.load` DIESES Styles, auch nach einem Wechsel von Hand:
  // die Karte entsteht mit dem Blindstil, der Online-Style der Ansicht kommt erst hier an, und
  // sein Ladefehler muss abstufen (LFH-558). Kachel-Fehler zählen nie (`stilFehlerWaechter.ts`).
  //
  // `diff: false` ist Pflicht: per Vorgabe difft setStyle bei URL-/Vektor-Styles asynchron, in
  // diesem Fenster meldet `isStyleLoaded()` den alten Style als geladen, der Poll liefe zu früh,
  // und der spätere Diff wischte unsere Layer weg (nur bei Vektor-Basemaps). `diff: false` setzt
  // synchron einen ungeladenen Style, der Poll vertagt zuverlässig.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (style === angewandterStyleRef.current) return; // Mount: Konstruktor hat ihn schon
    schliesseSpiderRef.current?.(); // setStyle wischt Spider-Sources/Layer → Controller-State sonst stale
    angewandterStyleRef.current = style;
    stilWaechterRef.current.stilAngewandt();
    // Eine laufende Messung überlebt `setStyle` nicht: `diff: false` wirft die Sources des
    // terra-draw-Adapters weg, und der legt sie nicht neu an. Die Messung wird vor dem Wechsel
    // geräumt und danach in derselben Form neu begonnen.
    const messForm = messenRef.current;
    if (messForm) messRef.current?.stoppen();
    // Dasselbe gilt für das Zonen-Zeichnen (LFH-825): der Deeplink startet es oft noch VOR dem
    // ersten Wechsel vom Blindstil auf den Style der Ansicht. Eine angefangene Figur geht dabei
    // verloren wie bei der Messung.
    const zoneForm = zeichnenArtRef.current.zoneZeichnen;
    if (zoneForm) zoneDrawRef.current?.stoppen();
    stilJsonAngewandtRef.current = false;
    map.setStyle(style, { diff: false });
    // Nach dem Neuaufbau der App-Ebenen wieder beginnen; ein schon anstehender Start deckt das ab.
    if (zoneForm) planeZonenStart(map);
    if (messForm) {
      map.once('style.load', () => {
        const noch = messenRef.current;
        if (noch && messRef.current) messRef.current.starten(noch);
      });
    }
    planeReAnlegenNachStyle(
      map,
      () => flaechenDatenRef.current,
      () => zonenDatenRef.current,
      () => fachebenenRef.current,
      () => bilderRef.current,
      () => markerDatenRef.current,
      () => einsatzortDatenRef.current,
      () => fremdebenenRef.current,
    );
    wendeKartenDatenAn(map, 'suchnadel', () =>
      sorgeFuerSuchnadelLayer(map, suchnadelRef.current.daten, suchnadelRef.current.farbe),
    );
    // Die Kreis-Vorschau (LLH-1043) überlebt `setStyle` nicht; neu aus dem Ref.
    wendeKartenDatenAn(map, 'kreis-vorschau', () => sorgeFuerKreisVorschau(map, kreisRef.current));
    // Ebenso die Vorschau der punktweisen Bearbeitung (LLH-1344).
    wendeKartenDatenAn(map, 'zone-bearbeiten', () =>
      sorgeFuerBearbeitungsVorschau(map, bearbeitungVorschauRef.current),
    );
    // Zuletzt angemeldet → dieser Eintrag läuft zuletzt, der Punkt liegt oben.
    wendeKartenDatenAn(map, 'eigenposition', () =>
      sorgeFuerEigenpositionLayer(
        map,
        eigenpositionRef.current.daten,
        eigenpositionRef.current.farbe,
      ),
    );
    // `planeZonenStart` ist stabil (nur Refs); er steht nur der Regel wegen in den Deps.
  }, [style, planeZonenStart]);

  // AttributionControl je View neu setzen: MapLibre hat keinen Setter für `customAttribution`.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (attribControlRef.current) {
      map.removeControl(attribControlRef.current);
      attribControlRef.current = null;
    }
    const ctrl = new maplibregl.AttributionControl({
      compact: true,
      customAttribution: attribution ?? '',
    });
    map.addControl(ctrl);
    attribControlRef.current = ctrl;
  }, [attribution]);

  // Klick-Handler verdrahten (onKarteKlick kann sich ändern → neu binden).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const handler = (e: maplibregl.MapMouseEvent) =>
      onKarteKlick?.({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    map.on('click', handler);
    // Nur der initiale Style-Ladefehler stuft die Basemap ab. MapLibre feuert 'error' auch für
    // einzelne fehlende Tiles, und zwar zwangsläufig vor 'load' (siehe stilFehlerWaechter.ts). Die
    // Klassifikation liegt im Wächter; hier wird verdrahtet und laut protokolliert.
    const fehler = (e: unknown) => {
      if (!stilWaechterRef.current.meldeFehler(e as { tile?: unknown })) return;
      console.warn('[Lagekarte] Basemap-Style nicht ladbar → Abstufung der Anzeige', e);
      onStyleFehler?.();
    };
    map.on('error', fehler);
    return () => {
      map.off('click', handler);
      map.off('error', fehler);
    };
  }, [onKarteKlick, onStyleFehler]);

  // Zeigerlage melden, über eine Ref, damit eine neue Callback-Identität die Handler nicht bei
  // jedem Render neu bindet.
  const onZeigerLageRef = useRef(onZeigerLage);
  onZeigerLageRef.current = onZeigerLage;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const bewegt = (e: maplibregl.MapMouseEvent) =>
      onZeigerLageRef.current?.({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    const verlassen = () => onZeigerLageRef.current?.(null);
    map.on('mousemove', bewegt);
    map.on('mouseout', verlassen);
    return () => {
      map.off('mousemove', bewegt);
      map.off('mouseout', verlassen);
    };
  }, []);

  // Maßstabsleiste (metrisch) in das Band des Kartenfußes hängen: `onAdd` legt das Element an und
  // abonniert `move`, `appendChild` verschiebt es ins Band, `onRemove` räumt ab.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !massstabZiel) return;
    const massstab = new maplibregl.ScaleControl({ maxWidth: 88, unit: 'metric' });
    massstabZiel.appendChild(massstab.onAdd(map));
    return () => {
      massstab.onRemove();
    };
  }, [massstabZiel]);

  // Startansicht einmalig anwenden, vor den Anflug-Effekten (`flyToZiel`, `eigenpositionAnflug`;
  // kommen sie in derselben Runde, gewinnt der Anflug). „Verbraucht" hängt an der Karteninstanz, nicht an einem Boolean: unter StrictMode
  // wird die erste Karte entfernt, ein Boolean-Ref ließe die zweite auf der Übersicht stehen.
  const startAufKarteRef = useRef<maplibregl.Map | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || startAnsicht === undefined || startAufKarteRef.current === map) return;
    startAufKarteRef.current = map;
    if (startAnsicht === null) return;
    if (startAnsicht.art === 'punkt') {
      map.jumpTo(
        { center: [startAnsicht.lng, startAnsicht.lat], zoom: startAnsicht.zoom },
        AUTOMATISCH,
      );
    } else {
      map.fitBounds(
        [
          [startAnsicht.west, startAnsicht.sued],
          [startAnsicht.ost, startAnsicht.nord],
        ],
        { padding: KARTENRAND_PX, maxZoom: PUNKT_ZOOM, duration: 0 },
        AUTOMATISCH,
      );
    }
  }, [startAnsicht]);

  // Marker-Tipp: im Bild halten, nie zoomen (LLH-1751). Nachgeführt wird NUR, wenn die Karte nach
  // dem Tipp kleiner wird — die Auswahl öffnet die Leiste, MapLibres ResizeObserver meldet danach
  // `resize` mit der neuen Größe. Ohne Größenänderung (Leiste schon offen) bewegt sich nichts; ein
  // Frame-Callback sähe noch die alte Größe (Review). Bedient die Person die Karte vorher selbst,
  // entfällt das Nachführen; nach einer Sekunde ohne `resize` ebenso.
  const sichtRandRechts = kartenKnopfBreite(token) + UEBERLAGERUNG_RAND + NACHFUEHR_LUFT;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sichtZiel) return;
    const beiResize = () => {
      aufraeumen();
      const canvas = map.getCanvas();
      const versatz = nachfuehrVersatz(
        map.project([sichtZiel.lng, sichtZiel.lat]),
        { breite: canvas.clientWidth, hoehe: canvas.clientHeight },
        {
          oben: NACHFUEHR_RAND,
          rechts: sichtRandRechts,
          unten: NACHFUEHR_RAND,
          links: NACHFUEHR_RAND,
        },
      );
      if (versatz) map.panBy(versatz, { duration: 300 }, BEDIENUNG);
    };
    const beiBewegung = (e: { originalEvent?: unknown }) => {
      if (e.originalEvent != null) aufraeumen();
    };
    const frist = window.setTimeout(() => aufraeumen(), NACHFUEHR_FRIST_MS);
    function aufraeumen() {
      window.clearTimeout(frist);
      map!.off('resize', beiResize);
      map!.off('movestart', beiBewegung);
    }
    map.on('resize', beiResize);
    map.on('movestart', beiBewegung);
    return aufraeumen;
    // Der Rand rechts hängt an der Dichte; ein Wechsel mitten im Tipp ist kein neuer Anlass.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [sichtZiel]);

  // Anflug auf ein gewähltes Ziel: nur heran, nie heraus (LLH-1751, `anflugZoom`). Folgt ein
  // Anflug auf einen noch fliegenden, zählt dessen Zielzoom statt des Zwischenzooms der Kurve.
  const anflugZielZoomRef = useRef<number | null>(null);
  const anflugNrRef = useRef(0);
  useEffect(() => {
    const map = mapRef.current;
    if (map && flyToZiel) {
      startAufKarteRef.current = map;
      const laufend = map.isMoving() ? anflugZielZoomRef.current : null;
      const zoom = anflugZoom(map.getZoom(), laufend);
      const nr = ++anflugNrRef.current;
      anflugZielZoomRef.current = zoom;
      map.flyTo({ center: [flyToZiel.lng, flyToZiel.lat], zoom }, BEDIENUNG);
      // Erst NACH dem Start: das `moveend` des abgebrochenen Vorgängers gehört nicht zu diesem.
      // Gelandet oder abgebrochen gilt das Ziel nicht mehr — außer ein neuerer Anflug läuft.
      map.once('moveend', () => {
        if (anflugNrRef.current === nr) anflugZielZoomRef.current = null;
      });
    }
  }, [flyToZiel]);

  // Erster Anflug der Eigenposition (LFH-766): Kreis im Bild statt festem Zoom. Ob er überhaupt
  // fliegt, entscheidet die Seite (Bedienung seit dem Einschalten).
  useEffect(() => {
    const map = mapRef.current;
    if (map && eigenpositionAnflug) {
      startAufKarteRef.current = map;
      fliegeEigenpositionAn(map, eigenpositionAnflug);
    }
  }, [eigenpositionAnflug]);

  // Bedienung der Kamera melden (LFH-766, `kamera.ts`). Der Rückruf der Seite ist je Render neu.
  // Eine Bedienung verbraucht auch die Startansicht (LLH-2594): wer die Karte schon bewegt hat,
  // bevor die Daten da sind, wird danach nicht weggezogen.
  const onBedienungRef = useRef(onBedienung);
  onBedienungRef.current = onBedienung;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return hoereAufBedienung(map, () => {
      startAufKarteRef.current = map;
      onBedienungRef.current?.();
    });
  }, []);

  // Abschnittsflächen-Daten in die Source spielen (und für setStyle-Re-Anlage merken). Nur bei
  // inhaltlicher Änderung (LFH-945, D5): neue Query-Daten mit gleichem Inhalt (Live-Kanal) oder eine
  // neu gebaute Prop kosteten sonst je Eigenpositions-Fix ein `setData` samt Neuaufbau im Worker.
  // Der Schlüssel ist billiger: Abschnittsflächen sind wenige Polygone.
  useEffect(() => {
    const fc = baueFlaechenFc(flaechen);
    const schluessel = JSON.stringify(fc);
    if (schluessel === flaechenSchluesselRef.current) return;
    flaechenSchluesselRef.current = schluessel;
    flaechenDatenRef.current = fc; // unbedingt: load/styledata/idle-Handler lesen daraus
    const map = mapRef.current;
    if (!map) return;
    // Stil noch nicht angewandt → vertagen (`wendeKartenDatenAn`), sonst ginge eine frisch
    // gezeichnete Fläche bis zum Reload verloren. Immer aus dem Ref lesen.
    wendeKartenDatenAn(map, 'abschnitte', () => {
      sorgeFuerAbschnittLayer(map, flaechenDatenRef.current);
      const src = map.getSource('abschnitte') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(flaechenDatenRef.current as never);
    });
  }, [flaechen]);

  // Flächen-Auswahlmenü (LFH-812): Liegen am Tipppunkt mehrere Flächen, gewinnt keiner der
  // Flächen-Hörer (`klickzielAm` → `mehrdeutig`); dieser Hörer öffnet stattdessen das Menü. Die
  // Wahl läuft über dieselben Callbacks wie der direkte Tipp. Alles über Refs, damit ein neuer
  // Callback oder Moduswechsel die Hörer nicht neu bindet.
  const [offeneWahl, setOffeneWahl] = useState<{
    nr: number;
    x: number;
    y: number;
    lngLat: { lng: number; lat: number };
    flaechen: Flaechenziel<maplibregl.MapGeoJSONFeature>[];
  } | null>(null);
  const flaechenwahlRef = useRef(flaechenwahl);
  flaechenwahlRef.current = flaechenwahl;
  const flaechenKlickRef = useRef({
    onZoneKlick,
    onFlaecheKlick,
    onFachebeneKlick,
    onFremdebeneKlick,
  });
  flaechenKlickRef.current = { onZoneKlick, onFlaecheKlick, onFachebeneKlick, onFremdebeneKlick };
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let nr = 0;
    const klick = (e: maplibregl.MapMouseEvent) => {
      const ziel = klickzielAm(map, e);
      if (ziel?.art !== 'mehrdeutig' || !flaechenwahlRef.current) return;
      nr += 1;
      setOffenesKontextmenue(null);
      setOffeneWahl({
        nr,
        x: e.point.x,
        y: e.point.y,
        lngLat: { lng: e.lngLat.lng, lat: e.lngLat.lat },
        flaechen: ziel.flaechen,
      });
    };
    // Der Anker sitzt in Pixeln; bei jeder Kartenbewegung schließt das Menü (wie das Auffächern).
    const schliesse = () => setOffeneWahl(null);
    map.on('click', klick);
    map.on('movestart', schliesse);
    return () => {
      map.off('click', klick);
      map.off('movestart', schliesse);
    };
  }, []);
  // Ein exklusiver Modus beginnt: ein offenes Menü gehört nicht mehr dazu.
  useEffect(() => {
    if (!flaechenwahl) setOffeneWahl(null);
  }, [flaechenwahl]);

  // Kontextmenü an der Kartenstelle (LFH-776, `openspec/changes/archive/2026-10-03-lfh-776-lagekarte-kontextmenue/design.md`
  // D2/D3): maplibre meldet Rechtsklick UND langen Druck (ab 6.11) als `contextmenu`. Es öffnet nur
  // an einem Ort (`istOrtsziel`: freie Karte, Fläche), nicht auf Punktziel oder Trefferzone. Der
  // Nachklick-Riegel hängt VOR jedem Dropdown am `window`: nach einem langen Druck schlössen die
  // Ereignisse des Abhebens das Menü sonst sofort oder landeten als Tipp auf der Karte.
  const [offenesKontextmenue, setOffenesKontextmenue] = useState<{
    nr: number;
    x: number;
    y: number;
    punkt: KartenKontextPunkt;
  } | null>(null);
  const kontextmenueRef = useRef(kontextmenue);
  kontextmenueRef.current = kontextmenue;
  useEffect(() => {
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;
    const riegel = erzeugeNachklickRiegel(container);
    let nr = 0;
    const kontext = (e: maplibregl.MapMouseEvent) => {
      if (!kontextmenueRef.current || !istOrtsziel(klickzielAm(map, e))) return;
      // Kräfte-Cluster (Donut) und Bildgriffe sind DOM-Marker ohne Klickebene: `queryRenderedFeatures`
      // sieht sie nicht. maplibres langer Druck trägt die Lage des Fingers, kein Ziel im DOM.
      const { clientX, clientY } = e.originalEvent;
      if (document.elementFromPoint(clientX, clientY)?.closest('.maplibregl-marker')) return;
      // Erst hier, wenn das Menü wirklich öffnet: ein langer Druck schärft den Riegel.
      const quelle = riegel.quelleFuerKontextmenue();
      nr += 1;
      setOffeneWahl(null);
      const ort = kontextmenueRef.current.ort;
      if (ort) {
        setOffenesKontextmenue(null);
        ort.oeffnen(
          { lng: e.lngLat.lng, lat: e.lngLat.lat, quelle },
          {
            x: e.point.x,
            y: e.point.y,
            breite: container.clientWidth,
            hoehe: container.clientHeight,
          },
        );
        return;
      }
      setOffenesKontextmenue({
        nr,
        x: e.point.x,
        y: e.point.y,
        punkt: { lng: e.lngLat.lng, lat: e.lngLat.lat, quelle },
      });
    };
    // Der Anker sitzt in Pixeln; bei jeder Kartenbewegung schließt das Menü.
    const schliesse = () => {
      setOffenesKontextmenue(null);
      kontextmenueRef.current?.ort?.schliessen();
    };
    map.on('contextmenu', kontext);
    map.on('movestart', schliesse);
    return () => {
      map.off('contextmenu', kontext);
      map.off('movestart', schliesse);
      riegel.abbauen();
    };
  }, []);
  const kontextmenueGesperrt = kontextmenue == null;
  useEffect(() => {
    if (kontextmenueGesperrt) setOffenesKontextmenue(null);
  }, [kontextmenueGesperrt]);
  const kontextInhalt =
    offenesKontextmenue && kontextmenue ? kontextmenue.inhalt(offenesKontextmenue.punkt) : null;

  const waehleFlaeche = (
    ziel: Flaechenziel<maplibregl.MapGeoJSONFeature>,
    lngLat: {
      lng: number;
      lat: number;
    },
  ) => {
    const {
      onZoneKlick: zone,
      onFlaecheKlick: abschnitt,
      onFachebeneKlick: fachebene,
      onFremdebeneKlick: fremdebene,
    } = flaechenKlickRef.current;
    const id = ziel.merkmal.properties?.id;
    if (ziel.art === 'zone') {
      if (id != null) zone?.(Number(id));
      return;
    }
    if (ziel.art === 'abschnitt') {
      if (id != null) abschnitt?.(Number(id));
      return;
    }
    const fremdId = fremdebeneIdVon(ziel.merkmal.layer.id);
    if (fremdId != null) {
      const id = ziel.merkmal.id;
      fremdebene?.(
        (ziel.merkmal.properties ?? {}) as Record<string, unknown>,
        fremdId,
        typeof id === 'number' ? id : undefined,
      );
      return;
    }
    const quelle = fachebeneQuelleVon(ziel.merkmal.layer.id);
    const fe = fachebenenRef.current.find((f) => f.def.key === quelle);
    if (!quelle || !fe) return;
    const aus = werteFachebenenKlickAus(ziel.merkmal, lngLat, fe.daten);
    fachebene?.(aus.props, quelle, aus.geometrie);
  };

  // Klick auf eine Fläche → Inspector, wenn der Tipp ihr gehört (`klickzielAm`).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const handler = (e: maplibregl.MapLayerMouseEvent) => {
      const ziel = klickzielAm(map, e);
      if (ziel?.art !== 'abschnitt') return;
      const id = ziel.merkmal.properties?.id;
      if (id != null) onFlaecheKlick?.(Number(id));
    };
    map.on('click', ABSCHNITT_KLICK_LAYER, handler);
    return () => {
      map.off('click', ABSCHNITT_KLICK_LAYER, handler);
    };
  }, [onFlaecheKlick]);

  // Registry des Bild-Resolvers (Key → Zeichenquelle): Marker und Gefahrzeichen der Zonen (LLH-2306).
  // `markerIconKey` ist die eine Quelle der Key-Bildung, identisch zu `icon` aus `baueMarkerFc` und
  // `zeichen` aus `baueZonenFc`. Der Resolver liest lazy, erst beim nächsten Kartenbild nach diesem
  // Effekt-Durchlauf.
  useEffect(() => {
    zeichenRegistryRef.current = baueZeichenRegistry(
      [...markers, ...zonenZeichenQuellen(zonen)],
      kartenTheme,
    );
  }, [markers, zonen, kartenTheme]);

  // Zonendaten in die Source spielen (und für setStyle-Re-Anlage merken).
  useEffect(() => {
    const fc = baueZonenFc(zonen, kartenTheme);
    zonenDatenRef.current = fc; // unbedingt: load/styledata/idle-Handler lesen daraus
    const map = mapRef.current;
    if (!map) return;
    // Stil noch nicht angewandt → vertagen (`wendeKartenDatenAn`). Immer aus dem Ref lesen.
    wendeKartenDatenAn(map, 'zonen', () => {
      sorgeFuerZonenLayer(map, zonenDatenRef.current);
      const src = map.getSource('zonen') as maplibregl.GeoJSONSource | undefined;
      if (src) src.setData(zonenDatenRef.current as never);
    });
  }, [zonen, kartenTheme]);

  // Klick auf eine Zone (Fläche ODER Linie) → Inspector, wenn der Tipp ihr gehört. Ein Hörer über
  // alle drei Ebenen: je Ebene feuerte ein Tipp auf Fläche und Linie zweimal.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const handler = (e: maplibregl.MapLayerMouseEvent) => {
      const ziel = klickzielAm(map, e);
      if (ziel?.art !== 'zone') return;
      const id = ziel.merkmal.properties?.id;
      if (id != null) onZoneKlick?.(Number(id));
    };
    const ebenen = [...ZONEN_KLICK_LAYER];
    map.on('click', ebenen, handler);
    return () => {
      map.off('click', ebenen, handler);
    };
  }, [onZoneKlick]);

  // Aktive Fachebenen rendern: Source/Layer sicherstellen, Daten einspielen, inaktive entfernen.
  // Vertagt über `wendeKartenDatenAn`.
  const vorherigeFachebenenRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const aktiv = fachebenen ?? [];
    fachebenenRef.current = aktiv;
    wendeKartenDatenAn(map, 'fachebenen', () => {
      const aktivKeys = new Set(aktiv.map((f) => f.def.key));
      // entfernte Ebenen abbauen
      for (const key of vorherigeFachebenenRef.current) {
        if (!aktivKeys.has(key as never)) entferneFachebeneLayer(map, key as never);
      }
      // aktive an-/nachlegen + Daten setzen
      for (const fe of aktiv) {
        if (fe.def.darstellung === 'raster') continue;
        sorgeFuerFachebeneLayer(map, fe.def, fe.daten, fe.farbe, fe.treffer);
        setzeFachebeneDaten(map, fe.def.key, fe.daten);
      }
      // Satellitenbilder (LLH-2021) als Rasterquellen unter allen Fachebenen, nach deren Anlage.
      wendeRasterFachebenenAn(map, aktiv);
      vorherigeFachebenenRef.current = aktivKeys as Set<string>;
      // Fachebenen-Layer landen oben → Marker erneut nach oben pinnen, sonst verdecken sie die
      // Marker und fangen deren Klicks ab.
      pinneMarkerLayerNachOben(map);
    });
  }, [fachebenen]);

  // Bild-Overlays synchronisieren; der Anker (`bildAnker`) hält sie unter Fremdebenen und Vektorlayern.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const aktiv = bilder ?? [];
    bilderRef.current = aktiv;
    wendeKartenDatenAn(map, 'bilder', () => {
      const aktivIds = synchronisiereBildLayer(map, aktiv, bildAnker(map));
      for (const id of vorherigeBilderRef.current) {
        if (!aktivIds.has(id)) entferneBildLayer(map, id);
      }
      vorherigeBilderRef.current = aktivIds;
    });
  }, [bilder]);

  // Fremdebenen (LLH-2099): je Ebene ein eigener Schlüssel für `wendeKartenDatenAn`
  // (`lagekarte/AGENTS.md`, „Vertagte Kartendaten tragen einen Schlüssel“). `useFremdebenen` hält
  // die Liste stabil, solange sich weder Daten noch Farbe ändern.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const aktiv = fremdebenen ?? [];
    fremdebenenRef.current = aktiv;
    const aktivIds = new Set(aktiv.map((f) => f.id));
    for (const id of vorherigeFremdebenenRef.current) {
      if (!aktivIds.has(id)) {
        wendeKartenDatenAn(map, `fremdebene-${id}`, () => entferneFremdebeneLayer(map, id));
      }
    }
    for (const fr of aktiv) {
      wendeKartenDatenAn(map, `fremdebene-${fr.id}`, () =>
        sorgeFuerFremdebeneLayer(map, fr.id, fr.daten, fr.farbe),
      );
    }
    vorherigeFremdebenenRef.current = aktivIds;
  }, [fremdebenen]);

  // Klick auf ein Objekt einer Fremdebene → Detailkarte nur zum Lesen, wenn der Tipp ihm gehört.
  // Die Fläche kommt über `klickzielAm` direkt oder aus dem Auswahlmenü (`waehleFlaeche`).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const binds = (fremdebenen ?? []).flatMap((fr) =>
      fremdebeneClickLayerIds(fr.id).map((id) => {
        const klick = (e: maplibregl.MapLayerMouseEvent) => {
          const gewinner = klickzielAm(map, e);
          if (!gewinner || !('merkmal' in gewinner) || gewinner.merkmal.layer.id !== id) return;
          const merkmalId = gewinner.merkmal.id;
          onFremdebeneKlick?.(
            (gewinner.merkmal.properties ?? {}) as Record<string, unknown>,
            fr.id,
            typeof merkmalId === 'number' ? merkmalId : undefined,
          );
        };
        map.on('click', id, klick);
        return { id, klick };
      }),
    );
    return () => {
      for (const b of binds) map.off('click', b.id, b.klick);
    };
  }, [fremdebenen, onFremdebeneKlick]);

  // Marker als GeoJSON-Layer + Clustering. Als letzter Daten-Effekt registriert → sein Eintrag läuft
  // zuletzt, die Marker-Layer liegen über Abschnitten/Zonen/Bildern; `sorgeFuerMarkerLayer` pinnt
  // sie zusätzlich nach oben.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // Das Kartenthema steht im Bildschlüssel (LLH-1141): ein Wechsel Nacht ↔ Tag gibt jedem Zeichen
    // ein anderes Bild, das der Resolver neu rastert — ohne Neuladen.
    const marker = baueMarkerFc(markers, markerPlakette, kartenTheme);
    const einsatzort = baueEinsatzortFc(markers, markerPlakette, kartenTheme);
    // Nur der Inhalt anders (Sichtung, Status, Beschriftung)? Dann bildet die Quelle dieselben
    // Bündel, und ein offener Spider bleibt stehen (LFH-668, D5).
    const nurInhalt = nurInhaltGeaendert(markerDatenRef.current, marker);
    markerDatenRef.current = marker;
    einsatzortDatenRef.current = einsatzort;
    // Cluster-Zusammensetzung kann sich geändert haben → DOM-Donuts verwerfen; ein
    // wiederverwendeter `cluster_id` zeigte sonst veraltete Segmente. Der Donut des offenen
    // Spiders entsteht im `render`-Abgleich neu, mit durchlässiger Hülle.
    const verwirfDonuts = () => {
      for (const id in clusterDomOnScreenRef.current) clusterDomOnScreenRef.current[id].remove();
      clusterDomOnScreenRef.current = {};
      clusterDomRef.current = {};
    };
    wendeKartenDatenAn(map, 'marker', () => {
      // Verglichen wird mit dem EINGESPIELTEN Stand: wurde vertagt, kann der Spider im Fenster
      // dazwischen auf dem alten Stand aufgegangen sein.
      const nurInhaltAngewandt = nurInhaltGeaendert(
        markerAngewandtRef.current,
        markerDatenRef.current,
      );
      markerAngewandtRef.current = markerDatenRef.current;
      reAnlegenMarker(map, markerDatenRef.current, einsatzortDatenRef.current);
      // Auch hier: bis zum vertagten `setData` hat der `render`-Abgleich die Donuts aus dem alten
      // Quellstand neu gebaut.
      verwirfDonuts();
      const spider = spiderDatenRef.current;
      if (!nurInhaltAngewandt) schliesseSpiderRef.current?.();
      else if (spider) {
        const leaves = aktualisiereSpiderBlaetter(spider.leaves, markerDatenRef.current);
        spiderDatenRef.current = { leaves, legs: spider.legs };
        setzeSpiderDaten(map, leaves, spider.legs);
      }
    });
    verwirfDonuts();
    // Ändern sich Menge, Folge oder Lage, hielte ein offener Spider einen veralteten
    // `getClusterLeaves`-Stand → einklappen. Ein reiner Inhaltswechsel klappt nichts zu.
    if (!nurInhalt) schliesseSpiderRef.current?.();
  }, [markers, markerPlakette, kartenTheme]);

  // Suchnadel nachführen (LFH-638): über den Markern, unter der Eigenposition (`suchnadelLayer.ts`).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    suchnadelRef.current = { daten: suchnadelFc(suchnadel ?? null), farbe: rollen.bedien };
    wendeKartenDatenAn(map, 'suchnadel', () =>
      sorgeFuerSuchnadelLayer(map, suchnadelRef.current.daten, suchnadelRef.current.farbe),
    );
  }, [suchnadel, rollen.bedien]);

  // Maße und Rolle der Griffe (Bild-Griffe, Radius-Griff des Kreises) gehen über einen Ref in die
  // Erzeugung: als Deps zerstörten sie die Griffe bei jedem Umschalten.
  const griffKontextRef = useRef<GriffKontext>({
    controlHeight: token.controlHeight,
    bedien: rollen.bedien,
  });
  griffKontextRef.current = { controlHeight: token.controlHeight, bedien: rollen.bedien };

  // Kreis-Vorschau und Radius-Griff nachführen (LLH-1043, design.md D5/D6). Die Ebenen tragen den
  // Präfix `td-` und liegen damit über der Eigenposition wie jede Zeichnung.
  const kreisMitteLat = kreis?.mitte?.lat ?? null;
  const kreisMitteLon = kreis?.mitte?.lon ?? null;
  const kreisRadius = kreis?.radiusM ?? null;
  const kreisFarbe = kreis?.farbe ?? null;
  const kreisAktiv = kreis != null;
  const kreisMitte = useMemo(
    () =>
      kreisMitteLat != null && kreisMitteLon != null
        ? { lat: kreisMitteLat, lon: kreisMitteLon }
        : null,
    [kreisMitteLat, kreisMitteLon],
  );
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!kreisAktiv) {
      kreisGriffRef.current?.zerstoeren();
      kreisGriffRef.current = null;
      wendeKartenDatenAn(map, 'kreis-vorschau', () => entferneKreisVorschau(map));
      return;
    }
    wendeKartenDatenAn(map, 'kreis-vorschau', () => sorgeFuerKreisVorschau(map, kreisRef.current));
    if (!kreisGriffRef.current) {
      kreisGriffRef.current = erzeugeKreisGriff(
        map,
        griffKontextRef.current,
        (r, fertig) => onKreisRadiusRef.current?.(r, fertig),
        // Der Mittengriff (LLH-1344) steht nur, wenn die Seite die Mitte annimmt.
        onKreisMitteRef.current ? (m, fertig) => onKreisMitteRef.current?.(m, fertig) : undefined,
      );
      // Nur der neue Griff bekommt seine Lage hier; ein bestehender folgt im Layout-Effekt unten.
      kreisGriffRef.current.set(kreisMitte, kreisRadius);
    }
  }, [kreisAktiv, kreisMitte, kreisRadius, kreisFarbe]);
  // Die Lage eines bestehenden Griffs folgt im Commit, nicht im passiven Effekt (LLH-1700): der
  // läuft später, unter Last erst nach weiteren Zeigerereignissen. Ein Effekt mit einem älteren
  // Zieh-Radius träfe dann nach `dragend` ein und legte den Griff in den Osten. Im Commit läuft
  // ein Zieh-Render noch im Zug, und der erste Commit nach dem Loslassen trägt den letzten Radius.
  useLayoutEffect(() => {
    if (kreisAktiv) kreisGriffRef.current?.set(kreisMitte, kreisRadius);
  }, [kreisAktiv, kreisMitte, kreisRadius]);

  // Punktweise Bearbeitung nachführen (LLH-1344, design.md D2): Vorschau und Griffe folgen dem
  // Stand der Seite; jede Änderung kommt als neue Geometrie (Identität aus dem Reducer).
  const bearbeitungAktiv = bearbeitung != null;
  const bearbeitungGeometrie = bearbeitung?.geometrie ?? null;
  const bearbeitungGewaehlt = bearbeitung?.gewaehlt ?? null;
  const bearbeitungFarbe = bearbeitung?.farbe ?? null;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!bearbeitungAktiv) {
      bearbeitungRef.current?.zerstoeren();
      bearbeitungRef.current = null;
      wendeKartenDatenAn(map, 'zone-bearbeiten', () => entferneBearbeitungsVorschau(map));
      return;
    }
    if (!bearbeitungRef.current) {
      bearbeitungRef.current = erzeugeBearbeitungsGriffe(map, griffKontextRef.current, (a) =>
        onBearbeitungRef.current?.(a),
      );
    }
    const griffe = bearbeitungRef.current;
    wendeKartenDatenAn(map, 'zone-bearbeiten', () => griffe.setze(bearbeitungVorschauRef.current));
  }, [bearbeitungAktiv, bearbeitungGeometrie, bearbeitungGewaehlt, bearbeitungFarbe]);

  // Eigenposition nachführen. Nach dem Marker-Effekt registriert, damit sie über den Markern liegt.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    eigenpositionRef.current = {
      daten: eigenpositionFc(eigenposition ?? null),
      farbe: rollen.bedien,
    };
    wendeKartenDatenAn(map, 'eigenposition', () =>
      sorgeFuerEigenpositionLayer(
        map,
        eigenpositionRef.current.daten,
        eigenpositionRef.current.farbe,
      ),
    );
  }, [eigenposition, rollen.bedien]);

  // Einzel-Marker-Klick → Inspector (schluessel) + Cursor. Cluster-Klick läuft über die
  // DOM-Donut-Marker (eigener Effekt unten).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // Ein Handler über alle Klickebenen: je Ebene feuerte ein Tipp auf Kreis, Kurzzeichen und
    // Trefferzone `onMarkerKlick` bis zu dreimal, womöglich mit verschiedenen Schlüsseln. Gewählt
    // wird, wenn der Tipp einem Marker gehört (`klickzielAm`) — nicht, wenn ein Personen-Cluster,
    // ein Fachebenen-Punkt oder -Bündel am Punkt gezeichnet ist und nur die Trefferzone träfe.
    const klickMarker = (e: maplibregl.MapLayerMouseEvent) => {
      const ziel = klickzielAm(map, e);
      if (ziel?.art !== 'marker') return;
      const schluessel = ziel.merkmal.properties?.schluessel;
      if (typeof schluessel === 'string') onMarkerKlick?.(schluessel);
    };
    const enter = () => {
      map.getCanvas().style.cursor = 'pointer';
    };
    const leave = () => {
      map.getCanvas().style.cursor = '';
    };
    // Aufgefächerte Spider-Leaves verhalten sich wie Einzelmarker (Klick → onMarkerKlick, Cursor).
    const klickLayer = [...MARKER_KLICK_LAYER, ...SPIDER_KLICK_LAYER];
    map.on('click', klickLayer, klickMarker);
    map.on('mouseenter', klickLayer, enter);
    map.on('mouseleave', klickLayer, leave);
    return () => {
      map.off('click', klickLayer, klickMarker);
      map.off('mouseenter', klickLayer, enter);
      map.off('mouseleave', klickLayer, leave);
    };
  }, [onMarkerKlick]);

  // Cluster als DOM-Donut-Marker: bei jedem render die sichtbaren Cluster aus der Source lesen und
  // HTML-Donuts erzeugen/wiederverwenden/entfernen. Der Donut zeigt die Typ-Zusammensetzung mit
  // Schatten (was ein WebGL-circle nicht kann).
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const aktualisiere = () => {
      // Solange Kacheln nachladen, bleiben die stehenden Donuts — sonst flackerten sie bei jedem
      // Zoom.
      // Nach `setStyle` fehlt die Quelle, bis die Neuanlage läuft; `isSourceLoaded` würfe dann, und
      // MapLibre meldete das als `error` ohne `tile` — im Abstufungsfenster eine falsche Abstufung.
      if (!map.getSource(MARKER_CLUSTER_QUELLE) || !map.isSourceLoaded(MARKER_CLUSTER_QUELLE))
        return;
      const neu: Record<string, maplibregl.Marker> = {};
      for (const f of map.querySourceFeatures(MARKER_CLUSTER_QUELLE)) {
        const props = f.properties as Record<string, unknown>;
        if (!props.cluster) continue;
        const clusterId = Number(props.cluster_id);
        // Derselbe Schlüssel wie der offene Spider (`spiderOffenRef`).
        const id = clusterSchluessel(MARKER_CLUSTER_QUELLE, clusterId);
        if (neu[id]) continue; // querySourceFeatures kann denselben Cluster über mehrere Tiles liefern
        let marker = clusterDomRef.current[id];
        if (!marker) {
          const coords = (f.geometry as GeoJSON.Point).coordinates as [number, number];
          const el = baueClusterDonut(props);
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            // Donut-Klick fächert auf (bei Großclustern Rückfall auf Reinzoomen).
            // `stopPropagation`, damit der allgemeine map-click nicht einklappt.
            oeffneSpiderRef.current?.(
              MARKER_CLUSTER_QUELLE,
              clusterId,
              coords,
              Number(props.point_count ?? 0),
            );
          });
          marker = new maplibregl.Marker({ element: el }).setLngLat(coords);
          clusterDomRef.current[id] = marker;
          // Neu gebaut, während sein Spider offen steht (reine Inhaltsänderung, LFH-668): die
          // Hülle sofort durchlässig, sonst finge sie im Handschuh-Modus den Tipp auf die Blätter.
          if (spiderOffenRef.current === id) setzeHuelleDurchlaessig(el, true);
        }
        neu[id] = marker;
        clusterMerkmale.set(marker, props);
        if (!clusterDomOnScreenRef.current[id]) marker.addTo(map);
      }
      for (const id in clusterDomOnScreenRef.current) {
        if (!neu[id]) {
          clusterDomOnScreenRef.current[id].remove();
          delete clusterDomRef.current[id];
        }
      }
      clusterDomOnScreenRef.current = neu;
    };
    map.on('render', aktualisiere);
    return () => {
      map.off('render', aktualisiere);
      for (const id in clusterDomOnScreenRef.current) clusterDomOnScreenRef.current[id].remove();
      clusterDomOnScreenRef.current = {};
      clusterDomRef.current = {};
    };
  }, []);

  // Spider-Controller: Donut-Klick fächert die Leaves auf und klappt zuverlässig wieder ein.
  // Setup-once, Map über Ref. Einklappen bei Karten-Move/Zoom, leerem Klick, ESC, erneutem oder
  // anderem Cluster-Klick; Daten- und Style-Wechsel rufen `schliesse()` über `schliesseSpiderRef`.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const leer = { type: 'FeatureCollection' as const, features: [] };

    // Gemeldet wird nur ein Wechsel; ein A→B-Wechsel ist für den Zuhörer kein Zuklappen.
    let gemeldet = false;
    const melde = (offen: boolean) => {
      if (gemeldet === offen) return;
      gemeldet = offen;
      onSpiderOffenRef.current?.(offen);
    };

    const klappeEin = () => {
      spiderTokenRef.current++; // in-flight getClusterLeaves entwerten (load-bearing)
      if (spiderOffenRef.current === null) return;
      setzeHuelleDurchlaessig(clusterDomRef.current[spiderOffenRef.current]?.getElement(), false);
      spiderOffenRef.current = null;
      spiderDatenRef.current = null;
      // `mapRef` wird im Map-Cleanup zuerst genullt → beim Unmount mit offenem Spider ist die Map
      // schon weg, und `getSource` würfe. Der Token-Bump läuft trotzdem.
      if (mapRef.current) setzeSpiderDaten(map, leer, leer);
    };
    const schliesse = () => {
      klappeEin();
      melde(false);
    };

    const oeffne = (
      quelle: (typeof CLUSTER_QUELLEN)[number],
      clusterId: number,
      center: [number, number],
      anzahl: number,
    ) => {
      const schluessel = clusterSchluessel(quelle, clusterId);
      if (spiderOffenRef.current === schluessel) {
        schliesse();
        return;
      } // Toggle / erneuter Klick
      klappeEin(); // A→B: A einklappen, ohne Zwischen-Meldung
      // Die Quelle des geklickten Donuts fragen: ein Personen-Cluster kennt `marker-cluster` nicht.
      // Die Spider-Quellen sind gemeinsam — offen ist höchstens einer.
      const src = map.getSource(quelle) as GeoJSONSource | undefined;
      if (!src) {
        melde(false);
        return;
      }
      // Großcluster → Fallback: reinzoomen (verkleinert Cluster, dann erneut auffächerbar).
      if (anzahl > SPIDER_CAP) {
        melde(false);
        src
          .getClusterExpansionZoom(clusterId)
          .then((zoom) => map.easeTo({ center, zoom }, BEDIENUNG))
          .catch(() => {
            /* Cluster nach Daten-Update weg → ignorieren */
          });
        return;
      }
      const token = ++spiderTokenRef.current;
      src
        .getClusterLeaves(clusterId, SPIDER_CAP, 0)
        .then((leaves) => {
          if (token !== spiderTokenRef.current) return; // stale (anderer Cluster geklickt / eingeklappt)
          const projektor: SpiderProjektor = {
            project: (ll) => map.project(ll),
            unproject: (px) => map.unproject([px.x, px.y]),
          };
          const props = leaves.map((f) => f.properties as MarkerProps);
          // Die Blätter kommen aus dem Worker-Stand der Quelle; kam inzwischen eine reine
          // Inhaltsänderung (die den Token nicht erhöht), gilt der neuere Inhalt (Review LFH-668).
          const { leaves: roh, legs } = baueSpiderFc(props, center, projektor);
          const leafFc = aktualisiereSpiderBlaetter(roh, markerDatenRef.current);
          setzeSpiderDaten(map, leafFc, legs);
          spiderOffenRef.current = schluessel;
          spiderDatenRef.current = { leaves: leafFc, legs };
          setzeHuelleDurchlaessig(clusterDomRef.current[schluessel]?.getElement(), true);
          melde(true);
        })
        .catch(() => {
          // Cluster nach Daten-Update weg → nichts offen. Ein neuerer Auftrag meldet selbst.
          if (token === spiderTokenRef.current) melde(false);
        });
    };

    oeffneSpiderRef.current = oeffne;
    schliesseSpiderRef.current = schliesse;

    // Esc klappt ein offenes Bündel ein und nimmt die Taste (LLH-1033): in der Capture-Phase am
    // Fenster, also vor den Zuhörern der Seite — erst das Bündel, dann die Auswahl, dann der Fokus.
    // Ohne offenes Bündel bleibt die Taste frei; ein offenes Overlay und ein Eingabefeld behalten sie.
    const aufKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || spiderOffenRef.current === null) return;
      const ziel = e.target instanceof Element ? e.target : null;
      if (ziel?.closest('input, textarea, [contenteditable="true"]')) return;
      if (escGehoertOverlay(e)) return;
      e.preventDefault();
      schliesse();
    };
    // Karten-Klick: ein Personen-Cluster (WebGL-Layer) fächert auf, wenn der Tipp ihm gehört
    // (`klickzielAm`). Jeder andere Klick klappt ein.
    const klick = (e: maplibregl.MapMouseEvent) => {
      const ziel = klickzielAm(map, e);
      if (ziel?.art === 'personenCluster')
        oeffne(PERSONEN_CLUSTER_QUELLE, ziel.clusterId, ziel.center, ziel.anzahl);
      else schliesse();
    };
    const zeiger = (an: boolean) => () => {
      map.getCanvas().style.cursor = an ? 'pointer' : '';
    };
    const rein = zeiger(true);
    const raus = zeiger(false);
    map.on('movestart', schliesse); // jede Karten-Bewegung/Zoom klappt ein
    map.on('click', klick);
    for (const id of PERSONEN_CLUSTER_KLICK_LAYER) {
      map.on('mouseenter', id, rein);
      map.on('mouseleave', id, raus);
    }
    window.addEventListener('keydown', aufKey, true);
    return () => {
      map.off('movestart', schliesse);
      map.off('click', klick);
      for (const id of PERSONEN_CLUSTER_KLICK_LAYER) {
        map.off('mouseenter', id, rein);
        map.off('mouseleave', id, raus);
      }
      window.removeEventListener('keydown', aufKey, true);
      schliesse();
    };
  }, []);

  // Viewport nach Kartenbewegung melden: Zoom immer, bbox erst ab `BBOX_MIN_ZOOM` — das Gate
  // schützt Energie (fragt `power=plant` live bei Overpass an) vor einer weltweiten Anfrage.

  useEffect(() => {
    const map = mapRef.current;
    if (!map || (!onBboxAenderung && !onZoomAenderung)) return;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const verarbeite = () => {
      const zoom = map.getZoom();
      onZoomAenderung?.(zoom);
      if (onBboxAenderung && zoom >= BBOX_MIN_ZOOM) {
        const b = map.getBounds();
        onBboxAenderung(`${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`);
      }
    };

    const melde = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(verarbeite, 600);
    };

    verarbeite(); // initial (z. B. wenn eine bbox-Ebene bei passendem Zoom aktiviert wird)
    map.on('moveend', melde);
    return () => {
      if (timer) clearTimeout(timer);
      map.off('moveend', melde);
    };
  }, [onBboxAenderung, onZoomAenderung]);

  // Klick auf ein Fachebenen-Objekt → Properties + Quelle nach oben (Detail-Panel). Gebündelte
  // Ebenen (KRITIS): ein Bündel oder Server-Sammelpunkt zoomt hinein — entscheidet
  // `entscheideFachebeneKlick`.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    // Kreis und Trefferzone (LFH-600) liegen ineinander: wer den Kreis nach außen verlässt, steht
    // noch in der Zone. Der Zeiger folgt deshalb der Menge der berührten Ebenen, nicht dem letzten
    // `mouseleave`.
    const beruehrt = new Set<string>();
    const binds = (fachebenen ?? [])
      .flatMap((fe) => fachebeneClickLayerIds(fe.def).map((id) => ({ id, fe })))
      .map(({ id, fe }) => {
        const quelle = fe.def.key;
        const klick = (e: maplibregl.MapLayerMouseEvent) => {
          // Nur der Gewinner des Tipps handelt (`klickzielAm`): im Ring eines Markers zoomt ein
          // Bündel hinein, ohne dass der Marker daneben zusätzlich gewählt wird.
          const gewinner = klickzielAm(map, e);
          if (gewinner?.art !== 'fachebene' || gewinner.merkmal.layer.id !== id) return;
          const feature = gewinner.merkmal;
          const props = (feature?.properties ?? {}) as Record<string, unknown>;
          // Nur gebündelte Ebenen kennen Bündel und Sammelpunkte.
          const ziel: FachebeneKlickZiel = fe.def.buendeln
            ? entscheideFachebeneKlick(props)
            : { art: 'einzel' };
          if (ziel.art !== 'einzel') {
            // Mittelpunkt aus dem Feature, nicht aus dem Klickort — sonst zöge das Hineinzoomen den
            // Bündelrand in die Bildmitte.
            const g = feature?.geometry;
            const center: [number, number] =
              g?.type === 'Point'
                ? [g.coordinates[0], g.coordinates[1]]
                : [e.lngLat.lng, e.lngLat.lat];
            if (ziel.art === 'buendel') {
              const src = map.getSource(fachebeneSourceId(quelle)) as GeoJSONSource | undefined;
              src
                ?.getClusterExpansionZoom(ziel.clusterId)
                .then((zoom) => map.easeTo({ center, zoom }, BEDIENUNG))
                .catch(() => {
                  /* Bündel nach Daten-Update weg → ignorieren */
                });
            } else {
              map.easeTo({ center, zoom: map.getZoom() + ziel.zoomSchritt }, BEDIENUNG);
            }
            return;
          }
          // Properties und volle Geometrie aus demselben Feature (siehe `werteFachebenenKlickAus`).
          const aus = werteFachebenenKlickAus(
            feature,
            { lng: e.lngLat.lng, lat: e.lngLat.lat },
            fe.daten,
          );
          onFachebeneKlick?.(aus.props, quelle, aus.geometrie);
        };
        const enter = () => {
          beruehrt.add(id);
          map.getCanvas().style.cursor = 'pointer';
        };
        const leave = () => {
          beruehrt.delete(id);
          if (beruehrt.size === 0) map.getCanvas().style.cursor = '';
        };
        map.on('click', id, klick);
        map.on('mouseenter', id, enter);
        map.on('mouseleave', id, leave);
        return { id, klick, enter, leave };
      });
    return () => {
      for (const b of binds) {
        map.off('click', b.id, b.klick);
        map.off('mouseenter', b.id, b.enter);
        map.off('mouseleave', b.id, b.leave);
      }
    };
  }, [fachebenen, onFachebeneKlick]);

  // Zeichenmodus an-/abschalten; Controller-Lifecycle über drawRef.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (zeichnen) {
      if (!drawRef.current) {
        drawRef.current = createZeichnung(
          map,
          (g) => {
            if (g.type === 'Polygon') onFlaecheGezeichnetRef.current?.(g);
          },
          (stand) => onZeichnenStandAenderungRef.current?.(stand),
          'td-abschnitt',
        );
      }
      drawRef.current.starten('polygon');
    } else if (drawRef.current) {
      drawRef.current.stoppen();
    }
  }, [zeichnen]);

  // Zonen-Zeichenmodus (Polygon/Linie) an-/abschalten; eigener Controller-Lifecycle.
  //
  // Erst mit geladenem Style (LFH-825, D6): der Zeichnen-Deeplink `?zeichnen=` startet den Modus
  // beim Kaltstart, während die Karte noch den Blindstil lädt — terra-draw legte seine Sources
  // dann auf einen ungeladenen Style („Style is not done loading“). Vertagt wird über
  // `planeZonenStart`.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (zoneZeichnen) {
      if (stilJsonAngewandtRef.current) starteZonenZeichnung(map);
      else planeZonenStart(map);
    } else if (zoneDrawRef.current) {
      zoneDrawRef.current.stoppen();
    }
    // `zoneZeichnenNonce` wird nicht gelesen — sie erzwingt ein Re-Fire bei gleichem Modus, damit
    // `starten()` einen offenen Entwurf verwirft. Die beiden Helfer sind stabil (nur Refs).
  }, [zoneZeichnen, zoneZeichnenNonce, starteZonenZeichnung, planeZonenStart]);

  // Messen an-/abschalten bzw. die Form wechseln; `starten` verwirft dabei die alte Figur.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (messen) {
      if (!messRef.current) {
        // Der Vorschaukreis der Form „Radius“ (LLH-1345) in der Bedienrolle, gelesen je Zeichnung.
        messRef.current = createMessung(
          map,
          (g, fertig) => onMessungRef.current?.(g, fertig),
          () => griffKontextRef.current.bedien,
        );
      }
      messRef.current.starten(messen);
    } else if (messRef.current) {
      messRef.current.stoppen();
    }
  }, [messen]);

  // „Messen ab hier“ (LFH-776, D6): nach dem Start genau einmal je `nr` den ersten Punkt setzen. Ein
  // Formwechsel startet neu und setzt ihn bewusst nicht noch einmal.
  const messStartGesetzt = useRef<number | null>(null);
  useEffect(() => {
    if (!messen || !messStart || messStartGesetzt.current === messStart.nr) return;
    messStartGesetzt.current = messStart.nr;
    messRef.current?.setzeStartpunkt(messStart);
  }, [messen, messStart]);

  // Stabile Ref für onPlatzierGeometrie (Callback-Identität soll den Effekt nicht neu auslösen).
  const onPlatzierGeometrieRef = useRef(onPlatzierGeometrie);
  onPlatzierGeometrieRef.current = onPlatzierGeometrie;
  const onGriffStandRef = useRef(onGriffStand);
  onGriffStandRef.current = onGriffStand;

  // Modus und Maße gehen über Refs in die Erzeugung: als Deps zerstörten sie die Griffe bei jedem
  // Umschalten. Einen Wechsel mitten in einer Ziehgeste stellt `bildHandles` bis `dragend` zurück;
  // die Maße gelten ab dem nächsten Platzieren.
  const griffModusRef = useRef<GriffModus>(griffModus ?? 'groesse');

  // Griffe nur an der Bild-ID erzeugen/zerstören, damit Ecken-Änderungen (Eingabe, Refetch) keine
  // laufende Ziehgeste unterbrechen. Live-Vorschau + PATCH bei dragend kapselt `bildHandles`.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !platzierBild) {
      handlesRef.current?.zerstoeren();
      handlesRef.current = null;
      return;
    }
    const handles = erzeugeBildHandles(
      map,
      platzierBild.id,
      platzierBild.ecken,
      (ecken) => {
        onPlatzierGeometrieRef.current?.(ecken);
      },
      griffKontextRef.current,
      griffModusRef.current,
      (stand) => onGriffStandRef.current?.(stand),
    );
    handlesRef.current = handles;
    return () => {
      // Beim Aushängen hat der Karten-Effekt die Griffe schon abgebaut (LFH-943).
      if (handlesRef.current !== handles) return;
      handles.zerstoeren();
      handlesRef.current = null;
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [platzierBild?.id]);

  // Ein Moduswechsel schaltet die laufende Griffgruppe um, statt sie neu zu bauen.
  useEffect(() => {
    griffModusRef.current = griffModus ?? 'groesse';
    handlesRef.current?.setzeModus(griffModusRef.current);
  }, [griffModus]);

  // Externe Ecken-Änderungen an die Griffe spiegeln; läuft nicht mid-drag.
  useEffect(() => {
    if (platzierBild) handlesRef.current?.setzeEcken(platzierBild.ecken);
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [platzierBild?.ecken]);

  // Die Hülle ist der Bezugsrahmen des Menü-Ankers: `e.point` zählt ab der Kartenecke.
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div
        ref={containerRef}
        style={{ width: '100%', height: '100%' }}
        data-testid="kartenflaeche"
      />
      {nichtDarstellbar && (
        // Zustand statt Karte (LLH-1353), Form des Leerzustands (`SeitenLeer`, der aber einen
        // Router braucht). Kein Wort über die Technik: das steht im Anwenderkapitel (LFH-1078).
        <div
          role="status"
          data-lfh="karte-nicht-darstellbar"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: token.padding,
            textAlign: 'center',
            color: token.colorTextSecondary,
            fontSize: token.fontSize,
          }}
        >
          {KARTE_NICHT_DARSTELLBAR}
        </div>
      )}
      <FlaechenwahlMenue
        key={offeneWahl?.nr}
        wahl={
          offeneWahl && {
            x: offeneWahl.x,
            y: offeneWahl.y,
            eintraege: offeneWahl.flaechen.map((f, i) => ({
              schluessel: String(i),
              text: flaechenKennung(f).text,
            })),
          }
        }
        onWaehlen={(schluessel) => {
          const ziel = offeneWahl?.flaechen[Number(schluessel)];
          if (ziel && offeneWahl) waehleFlaeche(ziel, offeneWahl.lngLat);
        }}
        onSchliessen={() => setOffeneWahl(null)}
        fokusZiel={() => mapRef.current?.getCanvas() ?? null}
      />
      <PunktankerMenue
        key={`kontext-${offenesKontextmenue?.nr}`}
        anker={kontextInhalt && offenesKontextmenue}
        ariaLabel="Aktionen an dieser Stelle"
        ankerKennung="kontextmenue-anker"
        kopf={kontextInhalt?.kopf}
        items={kontextInhalt?.items ?? []}
        onWaehlen={(key) => {
          if (offenesKontextmenue) kontextmenue?.onWaehlen(key, offenesKontextmenue.punkt);
        }}
        onSchliessen={() => setOffenesKontextmenue(null)}
        fokusZiel={() => mapRef.current?.getCanvas() ?? null}
      />
    </div>
  );
});

export default Kartenflaeche;
