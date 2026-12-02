import type {
  addProtocol,
  GetResourceResponse,
  RequestParameters,
  SpriteSpecification,
  StyleSpecification,
} from 'maplibre-gl';

/**
 * Online-Vektorstile über ein eigenes MapLibre-Protokoll laden (LLH-2248).
 *
 * Der Kartenproxy schreibt im Stil der Online-Quelle das Sprite auf `/api/map/proxy/{id}/sprite/…`
 * um, root-relativ wie Kacheln und Glyphen. MapLibre prüft die Sprite-URL aber VOR jedem
 * `transformRequest` mit `new URL(url)` ohne Basis (`normalizeSpriteURL`) und verwirft sie
 * („Invalid sprite URL … must be absolute"): ohne diesen Weg zeigt keine Online-Karte Symbole.
 * Beim Offline-Stil setzt `offlineStyle` das Sprite selbst absolut (LFH-781); den Online-Stil holt
 * MapLibre per URL, dort gab es keine Stelle zum Eingreifen.
 *
 * Nicht über MapLibres `transformStyle`: Mit dieser Option hält MapLibre jedes `setStyle` zurück,
 * bis der vorige Stil geladen ist. Das bräche das Abstufungsfenster beim Wechsel vom (noch
 * ungeladenen) Blindstil und ließe einen Wechsel nach einem gescheiterten Online-Stil für immer
 * hängen (`stilFehlerWaechter.ts`).
 *
 * Der Handler holt den Stil same-origin wie MapLibre selbst. Scheitert der Abruf, wirft er; MapLibre
 * meldet das als Stil-Ladefehler vor `style.load`, die Abstufung online → offline bleibt.
 */
export const ONLINE_STIL_PROTOKOLL = 'lfh-stil';

const PRAEFIX = `${ONLINE_STIL_PROTOKOLL}://`;

/** Adresse, unter der MapLibre den Online-Stil über den Handler lädt. `stilUrl` ist absolut. */
export function onlineStilAdresse(stilUrl: string): string {
  return PRAEFIX + stilUrl;
}

/** Die echte Stil-URL hinter einer `lfh-stil://`-Adresse. */
export function stilUrlAus(adresse: string): string {
  return adresse.startsWith(PRAEFIX) ? adresse.slice(PRAEFIX.length) : adresse;
}

/** Eine Sprite-URL gegen die Stil-URL auflösen; absolute bleiben, wie sie sind. */
function absolut(url: string, basis: string): string {
  return new URL(url, basis).href;
}

/** Setzt `sprite` (String oder Array-Form) absolut gegen die Stil-URL `basis`. */
export function absolutiereSprite(stil: StyleSpecification, basis: string): StyleSpecification {
  const sprite: SpriteSpecification | undefined = stil.sprite;
  if (sprite === undefined) return stil;
  if (typeof sprite === 'string') return { ...stil, sprite: absolut(sprite, basis) };
  return { ...stil, sprite: sprite.map((s) => ({ ...s, url: absolut(s.url, basis) })) };
}

/** Der Protokoll-Handler: Stil holen, Sprite absolut setzen, an MapLibre zurückgeben. */
export async function ladeOnlineStil(
  anfrage: RequestParameters,
  abbruch: AbortController,
): Promise<GetResourceResponse<StyleSpecification>> {
  const url = stilUrlAus(anfrage.url);
  const antwort = await fetch(url, {
    signal: abbruch.signal,
    // Wie MapLibre selbst: ohne Vorgabe aus `transformRequest` same-origin (Sitzungs-Cookie).
    credentials: anfrage.credentials ?? 'same-origin',
    headers: anfrage.headers,
  });
  if (!antwort.ok) {
    throw new Error(`Online-Stil nicht ladbar (${antwort.status}): ${url}`);
  }
  const stil = (await antwort.json()) as StyleSpecification;
  return {
    data: absolutiereSprite(stil, url),
    cacheControl: antwort.headers.get('Cache-Control'),
    expires: antwort.headers.get('Expires'),
  };
}

/**
 * Meldet den Handler bei MapLibre an; vor jedem `new maplibregl.Map` aufrufen (idempotent). Die
 * Karte reicht ihr `maplibregl` herein: dieses Modul bleibt ohne MapLibre-Laufzeit, weil
 * `basemapStil.ts` es auch in Seiten ohne Karte zieht.
 */
export function registriereOnlineStilProtokoll(maplibre: {
  addProtocol: typeof addProtocol;
}): void {
  maplibre.addProtocol(ONLINE_STIL_PROTOKOLL, ladeOnlineStil);
}
