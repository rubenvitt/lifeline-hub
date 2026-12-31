import { lazy, Suspense, use, type ReactElement } from 'react';
import { useLocation } from 'react-router';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';

const NeueAuftraegeSeite = lazy(() => import('../lebenslinie/auftraege/AuftraegeSeite'));

/**
 * Wählt an `/auftraege` zwischen der neuen Seite und der alten. Die Vollseite eines Befehls und die
 * Druckansicht darunter haben eigene Routen und bleiben die alten.
 */
export default function AuftraegeWeiche({ alt }: { alt: ReactElement }) {
  const neuerRahmen = use(NeuerRahmenContext);
  const ort = useLocation();
  if (!neuerRahmen) return alt;
  return (
    <Suspense fallback={neuerRahmen.gerippe(ort)}>
      <NeueAuftraegeSeite />
    </Suspense>
  );
}
