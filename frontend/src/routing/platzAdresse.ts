import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  createPath,
  resolvePath,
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

/** `state` für einen Eintrag, der auf der Seite `grund` einen Platz öffnet. */
export const platzStand = (
  grund: string,
  { herkunft, tiefe }: { herkunft?: string; tiefe?: number } = {},
): PlatzStand => ({
  platzVon: adresse(resolvePath(grund)),
  platzHerkunft: herkunft && adresse(resolvePath(herkunft)),
  platzTiefe: tiefe,
});

const standVon = (location: Location): PlatzStand | null =>
  (location.state as PlatzStand | null)?.platzVon ? (location.state as PlatzStand) : null;

/**
 * Der `state`, den ein Filter dem ersetzten Eintrag lässt: der einer offenen Akte. Ohne ihn stünde
 * die Liste nach dem Weg über eine andere Seite oben. Jeder andere fällt weg.
 */
export const keepPlatzStand = (location: Location): PlatzStand | undefined =>
  standVon(location) ?? undefined;

/** Läuft gerade {@link goOhneDruck}? Dann, ob `open` schon an seiner Adresse stand. */
let lauf: { isGleich: boolean } | null = null;
/** Der letzte Schritt ohne Druck: der Eintrag (`location.key`), von dem er ausgeht, und sein Ziel. */
let ohneDruck: { von: string; nach: string } | null = null;

/**
 * Geht einen Schritt, den niemand gedrückt hat, etwa mit der Antwort auf ein Speichern: Was der
 * Rahmen davor gestellt hat, bleibt stehen, und `geoeffnet` meldet ihn nicht. Gilt für jedes `open`
 * und `close`, das `schritt` sofort ruft. Liefert, ob `open` die Adresse nannte, die schon gilt.
 */
export function goOhneDruck(schritt: () => void): boolean {
  const dieser = { isGleich: false };
  lauf = dieser;
  try {
    schritt();
  } finally {
    lauf = null;
  }
  return dieser.isGleich;
}

/** Kam der Wechsel vom Eintrag `von` (`location.key`) zu `nach` ohne einen Druck zustande? */
export const isOhneDruck = (von: string, nach: Location): boolean =>
  ohneDruck?.von === von && ohneDruck.nach === adresse(nach);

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
 * Nummer dahinter (`/5`).
 */
export function akteAuf(grund: string, pfad: string): string | null {
  const [seite, filter = ''] = grund.split('?');
  const [ziel, angabe = ''] = pfad.split('?');
  const isAkte =
    ziel === seite
      ? angabe !== ''
      : ziel.startsWith(seite) && /^\/\d+$/.test(ziel.slice(seite.length));
  if (!isAkte) return null;
  const suche = new URLSearchParams(filter);
  new URLSearchParams(angabe).forEach((wert, name) => suche.set(name, wert));
  return suche.size > 0 ? `${ziel}?${suche}` : ziel;
}

export interface PlatzAdresse {
  /** Nennt `pfad` nur eine Angabe (`?einheit=6`), gilt sie an der Adresse der Seite. */
  open: (pfad: string) => void;
  /**
   * Öffnet, was der Rahmen kennt (ein Alarm), wenn es eine Akte dieser Seite ist; sonst `false`,
   * und der Rahmen geht den gewöhnlichen Weg.
   */
  openAkte: (pfad: string) => boolean;
  close: () => void;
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

  const open = (pfad: string) => {
    const { location: hier, seite } = aktuell.current;
    const ziel = resolvePath(pfad, seite.pathname);
    const nach = adresse(ziel);
    const herkunft = adresse(hier);
    if (!lauf) setDruck({ nach });
    if (nach === herkunft) {
      if (lauf) lauf.isGleich = true;
      return;
    }
    if (lauf) setDruck(null);
    ohneDruck = lauf && { von: hier.key, nach };
    const grundadresse = adresse(seite);
    const stand = standVon(hier);
    const vorige = stand?.platzVon === grundadresse ? stand.platzTiefe : undefined;
    const tiefe = herkunft === grundadresse ? 1 : vorige && vorige + 1;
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
      if (geht.current) return;
      const stand = standVon(hier);
      ohneDruck = lauf && { von: hier.key, nach: adresse(seite) };
      // Zurück statt weiter: Sonst öffnete der Rückweg, was eben geschlossen wurde.
      if (stand?.platzTiefe && stand.platzVon === adresse(seite)) {
        geht.current = true;
        navigate(-stand.platzTiefe);
      } else navigate(seite, { replace: true });
    },
    geoeffnet: druck?.nach === adresse(location) ? druck : null,
  };
}
