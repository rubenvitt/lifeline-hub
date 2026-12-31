import { lazy, Suspense, use, type ReactElement } from 'react';
import { useLocation } from 'react-router';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';

const NeuesTagebuch = lazy(() => import('../lebenslinie/etb/EtbSeite'));

/** Wählt an `/etb` zwischen dem neuen Tagebuch und dem alten. Der Rahmen entscheidet, nicht der Schalter. */
export default function EtbWeiche({ alt }: { alt: ReactElement }) {
  const neuerRahmen = use(NeuerRahmenContext);
  const ort = useLocation();
  if (!neuerRahmen) return alt;
  return (
    <Suspense fallback={neuerRahmen.gerippe(ort)}>
      <NeuesTagebuch />
    </Suspense>
  );
}
