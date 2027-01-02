import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  createPath,
  resolvePath,
  UNSAFE_DataRouterContext,
  useLocation,
  useNavigate,
  type Location,
  type Path,
} from 'react-router';

/**
 * Der offene Seitenplatz in der Adresse (`lebenslinie/bausteine/Seite.tsx`): Liste und offene Akte
 * haben je eine Adresse und sind trotzdem eine Seite. Der Verlaufseintrag einer Akte merkt sich
 * dafür die Adresse der Seite ohne Akte und die, von der aus sie aufging.
 */
interface PlatzStand {
  platzVon: string;
  /** Liste oder andere Akte, neben der sie aufging. Deren Eintrag trägt nicht immer einen Stand. */
  platzHerkunft?: string;
  /** Wie viele Schritte die Liste zurückliegt; fehlt, wenn sie nicht dahinter liegt (Link, Filter). */
  platzTiefe?: number;
  /** Eine andere Seite hat ihn geöffnet: `platzTiefe` führt zu ihr zurück, nicht zur Liste. */
  isPlatzVonAussen?: true;
}

/**
 * Eine Adresse zum Vergleichen, gleich wie sie geschrieben ist: Der Browser kodiert, was im Verlauf
 * steht (`für` → `f%C3%BCr`), und die Reihenfolge der Parameter bedeutet nichts.
 */
function adresse({ pathname, search }: Pick<Path, 'pathname' | 'search'>): string {
  const suche = new URLSearchParams(search);
  suche.sort();
  return createPath({ pathname: new URL(`http://x${pathname}`).pathname, search: `${suche}` });
}

/**
 * So viele Einträge behält der Browser im Verlauf eines Tabs (gemessen in Chromium), die ältesten
 * fallen weg. Liegt die Liste so viele Schritte zurück, gibt es sie dort nicht mehr, und ein
 * Rückschritt zu ihr täte nichts. Grenze: Wer danach mit dem Browser zu einer früheren Akte
 * zurückgeht, steht wieder näher an der weggefallenen Liste; „Schließen“ tut dort nichts.
 */
const VERLAUF_EINTRAEGE = 50;

/** `state` für einen Eintrag, der auf der Seite `grund` einen Platz öffnet. */
export const platzStand = (
  grund: string,
  { herkunft, tiefe }: { herkunft?: string; tiefe?: number } = {},
): PlatzStand => ({
  platzVon: adresse(resolvePath(grund)),
  platzHerkunft: herkunft && adresse(resolvePath(herkunft)),
  platzTiefe: tiefe,
});

/**
 * `state` für einen Sprung, der von einer anderen Seite aus einen Platz auf `grund` öffnet („Auftrag
 * erteilen“ am Tagebucheintrag): „Schließen“ führt dorthin zurück, auch aus dem, was an seine Stelle
 * tritt. Was jemand danach aus der Liste öffnet, schließt zur Liste. Ohne Herkunft, denn der Sprung ist
 * eine neue Seite und beginnt oben.
 */
export const platzStandVonAussen = (grund: string): PlatzStand => ({
  ...platzStand(grund, { tiefe: 1 }),
  isPlatzVonAussen: true,
});

const standVon = (location: Location): PlatzStand | null =>
  (location.state as PlatzStand | null)?.platzVon ? (location.state as PlatzStand) : null;

/**
 * Der `state`, den ein Filter dem ersetzten Eintrag lässt: der einer offenen Akte. Ohne ihn stünde
 * die Liste nach dem Weg über eine andere Seite oben. Jeder andere fällt weg.
 */
export const keepPlatzStand = (location: Location): PlatzStand | undefined =>
  standVon(location) ?? undefined;

/**
 * Wohin ein Schritt ohne Druck führte: `null` nirgends, `gleich` an die Adresse, die schon gilt,
 * `weiter` an eine andere. `weiter` heißt es auch, wenn die Person selbst schon unterwegs ist und der
 * Schritt deshalb unterblieb.
 */
type Folge = 'gleich' | 'weiter' | null;

/** Läuft gerade {@link goOhneDruck}? */
let lauf: { folge: Folge } | null = null;
/** Der letzte Schritt ohne Druck: der Eintrag (`location.key`), von dem er ausgeht, und sein Ziel. */
let ohneDruck: { von: string; nach: string } | null = null;

/**
 * Geht einen Schritt, den niemand gedrückt hat, etwa mit der Antwort auf ein Speichern: Was der
 * Rahmen davor gestellt hat, bleibt stehen, und `geoeffnet` meldet ihn nicht. Gilt für jedes `open`
 * und `close`, das `schritt` sofort ruft.
 */
export function goOhneDruck(schritt: () => void): Folge {
  const dieser: { folge: Folge } = { folge: null };
  lauf = dieser;
  try {
    schritt();
  } finally {
    lauf = null;
  }
  return dieser.folge;
}

/** Der `state` einer Weiterleitung, die niemand gedrückt hat: `ohneDruckVon` ist der Eintrag, den sie ersetzt. */
interface WeiterleitungStand {
  ohneDruckVon: string;
}

/**
 * `state` für eine Weiterleitung von `von` (`location.key`), etwa die Weiche der Module nach dem
 * Einsatzwechsel (LLH-2712): Was der Rahmen davor gestellt hat, bleibt stehen.
 */
export const weiterleitungStand = (von: string): WeiterleitungStand => ({ ohneDruckVon: von });

/** Kam der Wechsel vom Eintrag `von` (`location.key`) zu `nach` ohne einen Druck zustande? */
export const isOhneDruck = (von: string, nach: Location): boolean =>
  (ohneDruck?.von === von && ohneDruck.nach === adresse(nach)) ||
  (nach.state as Partial<WeiterleitungStand> | null)?.ohneDruckVon === von;

/** Hat {@link usePlatzAdresse} hier einen Platz geöffnet? Dann ist die Adresse kein Rollziel. */
export const isPlatzOffen = (location: Location): boolean => standVon(location) !== null;

/** Liegt zwischen beiden nur ein Platz, der auf- oder zuging? Dann rollt die Seite nicht. */
export function isGleicheSeite(a: Location, b: Location): boolean {
  const [von, nach] = [standVon(a), standVon(b)];
  return (
    (von !== null || nach !== null) &&
    (von?.platzHerkunft === adresse(b) ||
      nach?.platzHerkunft === adresse(a) ||
      (von?.platzVon ?? adresse(a)) === (nach?.platzVon ?? adresse(b)))
  );
}

/**
 * Wo die Akte `pfad` auf der Seite `grund` steht, mit deren Filtern; `null`, wenn `pfad` woanders
 * hinführt. Eine Akte steht an der Adresse der Seite mit einer Angabe (`?einheit=5`) oder einer
 * Nummer dahinter (`/5`), dazu `offen`, der Pfad einer Akte, die dort schon steht.
 */
export function akteAuf(grund: string, pfad: string, offen?: string): string | null {
  const [seite, filter = ''] = grund.split('?');
  const [ziel, angabe = ''] = pfad.split('?');
  const isAkte =
    ziel === seite
      ? angabe !== ''
      : ziel === offen || (ziel.startsWith(seite) && /^\/\d+$/.test(ziel.slice(seite.length)));
  if (!isAkte) return null;
  if (filter === '') return pfad;
  const angaben = [...new URLSearchParams(angabe)];
  const suche = new URLSearchParams(filter);
  for (const [name] of angaben) suche.delete(name);
  for (const [name, wert] of angaben) suche.append(name, wert);
  return `${ziel}?${suche}`;
}

/**
 * Die Akte `ziel` auf der Seite `seite` mit deren Filtern statt mit denen aus `damals`. `offen` ist
 * der Pfad der offenen Akte: Sie gehört zur Seite, auch wenn dahinter keine Nummer steht (`/neu`).
 */
function mitFilternVon(seite: Path, ziel: Path, damals: string, offen: string): Path | null {
  const alt = new URLSearchParams(damals);
  const angaben = [...new URLSearchParams(ziel.search)].filter(([name]) => !alt.has(name));
  const akte = akteAuf(
    createPath(seite),
    createPath({ pathname: ziel.pathname, search: `${new URLSearchParams(angaben)}` }),
    offen,
  );
  return akte === null ? null : resolvePath(akte);
}

/** Nennt `ziel` jeden Filter aus `filter` mit demselben Wert? */
function hasFilter(ziel: Path, filter: string): boolean {
  const suche = new URLSearchParams(ziel.search);
  return [...new URLSearchParams(filter)].every(([name, wert]) =>
    suche.getAll(name).includes(wert),
  );
}

/**
 * Ist ein Wechsel der Adresse bestellt, aber noch nicht gezeichnet? Lädt die nächste Seite, bleibt die
 * alte so lange im Bild (Übergang), und die öffentlichen Haken nennen nur den gezeichneten Ort.
 * `subscribe` meldet jede Änderung daran. Ohne Data Router (Tests) ist nie etwas bestellt.
 */
export function useBestellterWechsel() {
  const { key } = useLocation();
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  return useMemo(
    () => ({
      isBestellt: () => router !== undefined && router.state.location.key !== key,
      subscribe: (melde: () => void) => router?.subscribe(() => melde()) ?? (() => {}),
    }),
    [router, key],
  );
}

export interface PlatzAdresse {
  /**
   * Nennt `pfad` nur eine Angabe (`?einheit=6`), gilt sie an der Adresse der Seite, mit deren
   * Filtern. Eine volle Adresse gilt wörtlich. Wechselt der Filter, bevor `open` läuft (nach einem
   * Speichern), gilt der neue statt des genannten. Grenze: An einer Adresse ohne Nummer (`/neu`) nur
   * für die Akte, die gerade offen ist; eine andere solche behielte den genannten.
   *
   * `ersetzt` stellt sie an die Stelle der offenen Akte, etwa eines erledigten Formulars: „Zurück“
   * führt dann vor dieses, nicht in ein leeres.
   */
  open: (pfad: string, optionen?: { ersetzt?: boolean }) => void;
  /**
   * Öffnet, was der Rahmen kennt (ein Alarm), wenn es eine Akte dieser Seite ist; sonst `false`,
   * und der Rahmen geht den gewöhnlichen Weg.
   */
  openAkte: (pfad: string) => boolean;
  close: () => void;
  /** Ist ein Wechsel schon bestellt, aber noch nicht gezeichnet, oder fragt eine Rückfrage danach? */
  isUnterwegs: () => boolean;
  /** Wartet eine Verlassen-Rückfrage auf eine Antwort? */
  isGefragt: () => boolean;
  /**
   * Der Druck, der die Akte dieser Adresse geöffnet hat, bei jedem ein neues Objekt; `null`, wenn
   * sie von selbst da ist (Zurück, Link, Neuladen). Daran erkennt die `Seite`, dass jemand sie sehen
   * will.
   */
  geoeffnet: object | null;
}

/**
 * Öffnet und schließt den Platz einer Seite über ihre Adresse; die `Seite` bekommt das Ergebnis als
 * `adresse`. `grund` ist die Adresse der Seite ohne Platz, mit ihren Filtern. Jede Akte ist ein
 * Schritt im Verlauf: Zurück führt zur vorigen und dann zur Liste, Neuladen öffnet sie wieder. In
 * der Adresse steht eine Kennung, nie ein Name.
 */
export function usePlatzAdresse(grund: string): PlatzAdresse {
  const location = useLocation();
  const navigate = useNavigate();
  const [druck, setDruck] = useState<{ nach: string } | null>(null);
  const router = useContext(UNSAFE_DataRouterContext)?.router;
  // `open` und `close` laufen auch nach einem Speichern, das länger dauert als dieser Render.
  const jetzt = { location, seite: resolvePath(grund, location.pathname) };
  const aktuell = useRef(jetzt);
  useLayoutEffect(() => {
    aktuell.current = jetzt;
  });
  /** Der Rückschritt läuft schon. Ein zweiter Druck verließe sonst die Seite. */
  const geht = useRef(false);
  useEffect(() => {
    geht.current = false;
    // Lehnt eine Verlassen-Rückfrage ihn ab, steht der Browser wieder auf diesem Eintrag.
    const listener = () => {
      if (window.history.state?.key !== location.key) return;
      geht.current = false;
      ohneDruck = null;
    };
    window.addEventListener('popstate', listener);
    return () => {
      window.removeEventListener('popstate', listener);
      // Der Schritt ist gegangen. Derselbe Weg noch einmal, über Vor und Zurück, ist ein Druck.
      ohneDruck = null;
    };
  }, [location.key]);

  /**
   * Der Router zeichnet einen Wechsel als Übergang: Bis die nächste Seite steht, bleibt diese im Bild,
   * und eine Antwort holte die Person von dort zurück. Die öffentlichen Haken nennen nur den
   * gezeichneten Ort, und einen Rückschritt kennt der Router erst, wenn der Browser ihn geht. Fragt
   * eine Verlassen-Rückfrage gerade nach, gilt das gewählte Ziel ebenso; ein Schritt der Antwort
   * ersetzte es. Grenze: Beginnt die Akte mit der Antwort leer an derselben Adresse („noch eine“),
   * geht ihre Rückfrage mit der alten Erfassung, und der gewählte Wechsel entfällt.
   */
  const isUnterwegs = () =>
    geht.current ||
    (router !== undefined &&
      (router.state.location.key !== aktuell.current.location.key ||
        [...router.state.blockers.values()].some(({ state }) => state !== 'unblocked')));

  const isGefragt = () =>
    router !== undefined &&
    [...router.state.blockers.values()].some(({ state }) => state === 'blocked');

  const zielVon = (pfad: string): Path => {
    const { location: hier, seite } = aktuell.current;
    const ziel = resolvePath(pfad, seite.pathname);
    if (lauf) {
      // Dieselbe Akte noch einmal („Speichern und noch eine“), nur die Filter sind andere.
      const gleiche = mitFilternVon(seite, ziel, seite.search, hier.pathname);
      if (gleiche && adresse(gleiche) === adresse(hier)) return hier;
    }
    // `pfad` stammt aus dem Render dieses `open`, `seite` ist die Seite von heute.
    const damals = jetzt.seite.search;
    const isMitFiltern = hasFilter(ziel, damals);
    if (pfad.startsWith('?') || (isMitFiltern && damals !== seite.search))
      return mitFilternVon(seite, ziel, isMitFiltern ? damals : '', hier.pathname) ?? ziel;
    return ziel;
  };

  const open: PlatzAdresse['open'] = (pfad, { ersetzt = false } = {}) => {
    const { location: hier, seite } = aktuell.current;
    const ziel = zielVon(pfad);
    const nach = adresse(ziel);
    const herkunft = adresse(hier);
    if (lauf) lauf.folge = nach === herkunft ? 'gleich' : 'weiter';
    if (lauf && isUnterwegs()) return;
    setDruck(lauf ? null : { nach });
    if (nach === herkunft) return;
    ohneDruck = lauf && { von: hier.key, nach };
    const grundadresse = adresse(seite);
    const stand = standVon(hier);
    const vorige = stand?.platzVon === grundadresse ? stand.platzTiefe : undefined;
    const isVonAussen = vorige !== undefined && stand?.isPlatzVonAussen === true;
    if (ersetzt) {
      const neu = platzStand(grundadresse, { herkunft: stand?.platzHerkunft, tiefe: vorige });
      const state = isVonAussen ? { ...neu, isPlatzVonAussen: true } : neu;
      navigate(ziel, { state, replace: true });
      return;
    }
    const tiefe = herkunft === grundadresse ? 1 : isVonAussen ? undefined : vorige && vorige + 1;
    navigate(ziel, { state: platzStand(grundadresse, { herkunft, tiefe }) });
  };

  return {
    open,
    openAkte: (pfad: string) => {
      const akte = akteAuf(createPath(aktuell.current.seite), pfad);
      if (akte !== null) open(akte);
      return akte !== null;
    },
    close: () => {
      const { location: hier, seite } = aktuell.current;
      if (lauf) lauf.folge = 'weiter';
      if (lauf ? isUnterwegs() : geht.current) return;
      const stand = standVon(hier);
      ohneDruck = lauf && { von: hier.key, nach: adresse(seite) };
      // Zurück statt weiter: Sonst öffnete der Rückweg, was eben geschlossen wurde.
      const tiefe = stand?.platzVon === adresse(seite) ? stand.platzTiefe : undefined;
      if (tiefe && tiefe < VERLAUF_EINTRAEGE) {
        geht.current = true;
        navigate(-tiefe);
      } else navigate(seite, { replace: true });
    },
    isUnterwegs,
    isGefragt,
    geoeffnet: druck?.nach === adresse(location) ? druck : null,
  };
}
