import { lazy, Suspense, use, type ReactElement } from 'react';
import { useLocation } from 'react-router';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { isAlteBetroffeneAnsicht } from '../personen/betroffeneWeiche';

const NeueBetroffeneSeite = lazy(() => import('../lebenslinie/betroffene/BetroffeneSeite'));

/**
 * Wählt an `/personen` zwischen der neuen Liste und der alten Seite; Karte und Anmeldung sind auch im
 * neuen Rahmen noch Ansichten der alten. Aufnahme, Akte und Drucke haben eigene Routen.
 */
export default function BetroffeneWeiche({ alt }: { alt: ReactElement }) {
  const neuerRahmen = use(NeuerRahmenContext);
  const ort = useLocation();
  if (!neuerRahmen || isAlteBetroffeneAnsicht(ort.pathname, ort.search)) return alt;
  return (
    <Suspense fallback={neuerRahmen.gerippe(ort)}>
      <NeueBetroffeneSeite />
    </Suspense>
  );
}
