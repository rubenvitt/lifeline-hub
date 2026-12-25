import { useEffect, useRef } from 'react';
import { useLocation, useNavigate, type Location } from 'react-router';

/**
 * Der offene Seitenplatz in der Adresse (`lebenslinie/bausteine/Seite.tsx`): Liste und offene Akte
 * haben je eine Adresse und sind trotzdem eine Seite. Der Verlaufseintrag einer Akte merkt sich
 * dafür die Adresse der Seite ohne Akte und wie viele Schritte sie zurückliegt.
 */
interface PlatzStand {
  platzVon: string;
  /** Fehlt, wenn die Akte nicht von der Liste aus geöffnet wurde (Link, neuer Tab). */
  platzTiefe?: number;
}

/** `state` für einen Eintrag, der auf der Seite `grund` einen Platz öffnet. */
export const platzStand = (grund: string, tiefe?: number): PlatzStand => ({
  platzVon: grund,
  platzTiefe: tiefe,
});

const standVon = (location: Location): PlatzStand | null =>
  (location.state as PlatzStand | null)?.platzVon ? (location.state as PlatzStand) : null;

const adresse = (location: Location): string => location.pathname + location.search;

/** Liegt zwischen beiden nur ein Platz, der auf- oder zuging? Dann rollt die Seite nicht. */
export function isGleicheSeite(a: Location, b: Location): boolean {
  const [von, nach] = [standVon(a), standVon(b)];
  return (
    (von !== null || nach !== null) &&
    (von?.platzVon ?? adresse(a)) === (nach?.platzVon ?? adresse(b))
  );
}

/**
 * Öffnet und schließt den Platz einer Seite über ihre Adresse. `grund` ist die Adresse der Seite
 * ohne Platz, mit ihren Filtern. Jede Akte ist ein Schritt im Verlauf: Zurück führt zur vorigen und
 * dann zur Liste, Neuladen öffnet sie wieder. In der Adresse steht eine Kennung, nie ein Name.
 */
export function usePlatzAdresse(grund: string) {
  const location = useLocation();
  const navigate = useNavigate();
  const stand = standVon(location);
  /** Der Rückschritt läuft schon. Ein zweiter Druck verließe sonst die Seite. */
  const geht = useRef(false);
  useEffect(() => {
    geht.current = false;
  }, [location.key]);

  return {
    open: (pfad: string) => {
      if (pfad === adresse(location)) return;
      const tiefe = adresse(location) === grund ? 1 : stand?.platzTiefe && stand.platzTiefe + 1;
      navigate(pfad, { state: platzStand(grund, tiefe) });
    },
    close: () => {
      if (geht.current) return;
      geht.current = true;
      // Zurück statt weiter: Sonst öffnete der Rückweg, was eben geschlossen wurde.
      if (stand?.platzTiefe && stand.platzVon === grund) navigate(-stand.platzTiefe);
      else navigate(grund, { replace: true });
    },
  };
}
