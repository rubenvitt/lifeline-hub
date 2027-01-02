import { lazy, Suspense, useState } from 'react';
import type { Person } from '../../api/types';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type { useHandlung } from '../kraefte/useHandlung';
import { betroffenWeg } from '../kraefte/useRueckwege';
import type { PersonSchritte } from './usePersonSchritte';

const AbgleichVorschlagModal = lazy(() => import('../../personen/AbgleichVorschlagModal'));

/**
 * Der Dialog von heute: Wer ist die vermisste Person unter denen, die da sind? Geht er weg, bevor die
 * Antwort da ist, steht ihre Ablehnung im Fuß des Seitenblicks.
 */
export function BlickAbgleich({
  vermisst,
  gefundene,
  schritte,
  handlung,
  onZu,
}: {
  vermisst: Person;
  gefundene: readonly Person[];
  schritte: PersonSchritte;
  handlung: Pick<ReturnType<typeof useHandlung>, 'run'>;
  onZu: () => void;
}) {
  const [versuch, setVersuch] = useState<{ laeuft: boolean; fehler?: unknown }>({ laeuft: false });
  const send = async (gefundenId: number) => {
    const gefunden = gefundene.find((g) => g.id === gefundenId);
    if (!gefunden) return;
    setVersuch({ laeuft: true });
    const sachen = [`${betroffenWeg(vermisst.id)}-abgleich`];
    let fehler: unknown;
    const isGelungen = await handlung.run({
      vorgang: 'abgleich',
      sachen,
      betrifft: () => sachen,
      send: async () => {
        try {
          await schritte.schlageAbgleichVor(vermisst, gefunden);
        } catch (e) {
          fehler = e;
          throw e;
        }
      },
      scheitert: `${registrierAnzeige(vermisst.registrier_nr)}: Abgleich nicht vorgeschlagen`,
    });
    if (isGelungen) onZu();
    else setVersuch({ laeuft: false, fehler });
  };
  return (
    <Suspense fallback={null}>
      <AbgleichVorschlagModal
        vermisst={vermisst}
        gefundene={gefundene}
        isPending={versuch.laeuft}
        fehler={versuch.fehler}
        onCancel={onZu}
        onFinish={(id) => void send(id)}
      />
    </Suspense>
  );
}
