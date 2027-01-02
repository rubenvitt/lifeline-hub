import { lazy, Suspense, use, type ReactElement } from 'react';
import { useLocation } from 'react-router';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';

const NeueUeberblickSeite = lazy(() => import('../lebenslinie/ueberblick/UeberblickSeite'));

/** Wählt an `/ueberblick` zwischen der neuen Seite und der alten. */
export default function UeberblickWeiche({ alt }: { alt: ReactElement }) {
  const neuerRahmen = use(NeuerRahmenContext);
  const ort = useLocation();
  if (!neuerRahmen) return alt;
  return (
    <Suspense fallback={neuerRahmen.gerippe(ort)}>
      <NeueUeberblickSeite />
    </Suspense>
  );
}
