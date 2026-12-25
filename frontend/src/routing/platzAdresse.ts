import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, type Location } from 'react-router';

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

/** `state` für einen Eintrag, der auf der Seite `grund` einen Platz öffnet. */
export const platzStand = (
  grund: string,
  { herkunft, tiefe }: { herkunft?: string; tiefe?: number } = {},
): PlatzStand => ({ platzVon: grund, platzHerkunft: herkunft, platzTiefe: tiefe });

const standVon = (location: Location): PlatzStand | null =>
  (location.state as PlatzStand | null)?.platzVon ? (location.state as PlatzStand) : null;

const adresse = (location: Location): string => location.pathname + location.search;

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
  const [druck, setDruck] = useState<{ pfad: string } | null>(null);
  // `open` und `close` laufen auch nach einem Speichern, das länger dauert als dieser Render.
  const aktuell = useRef({ location, grund });
  useLayoutEffect(() => {
    aktuell.current = { location, grund };
  });
  /** Der Rückschritt läuft schon. Ein zweiter Druck verließe sonst die Seite. */
  const geht = useRef(false);
  useEffect(() => {
    geht.current = false;
    // Lehnt eine Verlassen-Rückfrage ihn ab, steht der Browser wieder auf diesem Eintrag.
    const listener = () => {
      if (window.history.state?.key === location.key) geht.current = false;
    };
    window.addEventListener('popstate', listener);
    return () => window.removeEventListener('popstate', listener);
  }, [location.key]);

  const open = (pfad: string) => {
    const { location: hier, grund: seite } = aktuell.current;
    const herkunft = adresse(hier);
    setDruck({ pfad });
    if (pfad === herkunft) return;
    const stand = standVon(hier);
    const vorige = stand?.platzVon === seite ? stand.platzTiefe : undefined;
    const tiefe = herkunft === seite ? 1 : vorige && vorige + 1;
    navigate(pfad, { state: platzStand(seite, { herkunft, tiefe }) });
  };

  return {
    open,
    openAkte: (pfad: string) => {
      const akte = akteAuf(aktuell.current.grund, pfad);
      if (akte !== null) open(akte);
      return akte !== null;
    },
    close: () => {
      const { location: hier, grund: seite } = aktuell.current;
      const stand = standVon(hier);
      // Zurück statt weiter: Sonst öffnete der Rückweg, was eben geschlossen wurde.
      if (stand?.platzTiefe && stand.platzVon === seite) {
        if (geht.current) return;
        geht.current = true;
        navigate(-stand.platzTiefe);
      } else navigate(seite, { replace: true });
    },
    geoeffnet: druck?.pfad === adresse(location) ? druck : null,
  };
}
