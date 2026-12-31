import { use, useLayoutEffect, type ReactNode, type RefObject } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { Menue, Taste } from '../bausteine';
import type { MenuePunkt } from '../bausteine/Menue';
import { PlatzLageContext } from '../bausteine/platzLage';
import { useKeepFocus } from '../kraefte/useKeepFocus';

interface AkteFussAngaben {
  /** Liegt in der Akte. */
  flaeche: RefObject<HTMLElement | null>;
  /** Was gerade an Schritten dasteht. Ändert es sich, nimmt der Fuß kurz keinen Druck an. */
  stelle: string;
  /** Der nächste Schritt zuerst. */
  tasten: readonly MenuePunkt[];
  /** Was unter „Mehr“ steht; am Handy steht es im Kopf der Akte. */
  punkte: readonly MenuePunkt[];
  /** Woran die letzten Schritte scheiterten. */
  gruende: readonly string[];
  /** Der Satz statt der Schritte. */
  sperre: string | null;
  /** Gesetzt, wenn der neue Stand nicht geladen ist: Dann steht das statt der Schritte da. */
  onErneut?: () => void;
  laeuft: boolean;
}

/** Der Fuß einer Akte mit Schritten; `press` gilt auch für einen, der im Inhalt steht. */
export function useAkteFuss({
  flaeche,
  stelle,
  tasten,
  punkte,
  gruende: alle,
  sperre,
  onErneut,
  laeuft,
}: AkteFussAngaben) {
  const { isHandy = false } = use(PlatzLageContext);
  // An der Stelle einer Taste steht nach ihrem Druck die nächste: Der zweite Tipp eines Doppeltipps mit
  // Handschuh löste sie mit aus.
  const riegel = useBestaetigungsRiegel();
  useLayoutEffect(() => {
    riegel.angefragt();
    // Der Riegel ist je Bild ein neuer; er zählt in einem Ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stelle]);
  const press = (punkt: MenuePunkt) => {
    if (!riegel.gesperrt() && !laeuft) punkt.onWahl();
  };
  const focusFuss = () => {
    const akte = flaeche.current?.closest<HTMLElement>('.ll-akte');
    (akte?.querySelector<HTMLElement>('.ll-akte-fuss button') ?? akte)?.focus({
      preventScroll: true,
    });
  };
  useKeepFocus(laeuft, focusFuss);

  /** Steht auch neben einer Sperre: Warum es eben nicht ging, sagt sie nicht. */
  const gruende = [...new Set(alle)];
  const renderFuss = (): ReactNode => {
    const menue = !isHandy && punkte.length > 0 && <Menue punkte={punkte} />;
    if (!sperre && !onErneut && tasten.length === 0 && !menue && gruende.length === 0) return null;
    return (
      <>
        {gruende.map((grund) => (
          <p key={grund} role="alert" className="ll-akte-folge ll-akte-ablehnung">
            {grund}
          </p>
        ))}
        {sperre && <p className="ll-akte-folge">{sperre}</p>}
        {onErneut && !sperre ? (
          <>
            <p className="ll-akte-folge">Der neue Stand ist nicht geladen.</p>
            <Taste onClick={onErneut}>Erneut laden</Taste>
          </>
        ) : (
          tasten.map((punkt, i) => (
            <Taste key={punkt.text} haupt={i === 0} laeuft={laeuft} onClick={() => press(punkt)}>
              {punkt.text}
            </Taste>
          ))
        )}
        {menue}
      </>
    );
  };
  return { fuss: renderFuss(), press, focusFuss };
}
