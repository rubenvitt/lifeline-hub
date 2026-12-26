import { lazy, Suspense, use, type ReactElement } from 'react';
import { Navigate, useLocation } from 'react-router';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { buildSeitenAdresse, isAlteKraefteAnsicht } from '../kraefte/kraefteWeiche';

const NeueKraefteSeite = lazy(() => import('../lebenslinie/kraefte/KraefteSeite'));

/**
 * Wählt an den Routen `kraefteuebersicht` und `einheiten/:einheitId` zwischen der neuen Tafel und der
 * alten Seite. Beide Routen tragen dieses eine Bauteil: So behält React die Tafel, wenn eine Akte an
 * ihrer eigenen Adresse auf- und zugeht.
 */
export default function KraefteWeiche({ alt }: { alt: ReactElement }) {
  const neuerRahmen = use(NeuerRahmenContext);
  const ort = useLocation();
  if (!neuerRahmen) return alt;
  const seitenAdresse = buildSeitenAdresse(ort);
  return (
    <>
      {seitenAdresse && (
        <Navigate to={{ ...seitenAdresse, hash: ort.hash }} state={ort.state} replace />
      )}
      {isAlteKraefteAnsicht(ort) ? (
        alt
      ) : (
        <Suspense fallback={neuerRahmen.gerippe(ort)}>
          <NeueKraefteSeite />
        </Suspense>
      )}
    </>
  );
}
