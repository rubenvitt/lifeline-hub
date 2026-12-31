import { lazy, Suspense, use, type ReactElement } from 'react';
import { useLocation } from 'react-router';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';

const NeueMeldungenSeite = lazy(() => import('../lebenslinie/meldungen/MeldungenSeite'));

/**
 * Wählt an `/meldungen` und `/lagemeldungen` zwischen der neuen Seite und der alten. Im neuen Rahmen ist
 * beides eine Seite an zwei Adressen: Beide Routen tragen dieses Bauteil, damit React sie samt Suche und
 * Rollstand behält.
 */
export default function MeldungenWeiche({
  sicht,
  alt,
}: {
  sicht: 'meldungen' | 'lage';
  alt: ReactElement;
}) {
  const neuerRahmen = use(NeuerRahmenContext);
  const ort = useLocation();
  if (!neuerRahmen) return alt;
  return (
    <Suspense fallback={neuerRahmen.gerippe(ort)}>
      <NeueMeldungenSeite sicht={sicht} />
    </Suspense>
  );
}
