import AnmeldungEndetHinweis from '../../auth/AnmeldungEndetHinweis';
import { isLetzteViertelstunde } from '../../auth/anmeldungEndet';
import { useAuth } from '../../auth/AuthContext';
import { KopfGrundProvider } from '../../components/kopfGrund';
import { useMinutenTakt } from '../../components/useMinutenTakt';
import type { Hand, Licht } from './useUmstaende';

interface AnmeldungEndetProps {
  /** Im klebenden Kopf steht der Hinweis nur in der letzten Viertelstunde, sonst rollt er mit. */
  ort: 'kopf' | 'seite';
  licht: Licht;
  hand: Hand;
}

/** Wann die Anmeldung endet, mit dem Weg zum Erneuern. Der Rahmen setzt es an beide Orte. */
export function AnmeldungEndet({ ort, licht, hand }: AnmeldungEndetProps) {
  const { benutzer } = useAuth();
  const jetzt = useMinutenTakt();
  const isLetzte = isLetzteViertelstunde(benutzer?.sitzung_endet_spaetestens, jetzt);
  if (isLetzte !== (ort === 'kopf')) return null;
  return (
    <div
      className={ort === 'kopf' ? 'll ll-rahmen-anmeldung' : 'll-rahmen-anmeldung'}
      data-licht={licht}
      data-hand={hand}
    >
      <KopfGrundProvider value={licht === 'tag' ? 'hell' : 'dunkel'}>
        <AnmeldungEndetHinweis kompakt={false} />
      </KopfGrundProvider>
    </div>
  );
}
