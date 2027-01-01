import { lazy, Suspense, useState } from 'react';
import type { Person } from '../../api/types';
import { registrierAnzeige } from '../../api/einsatzPerson';
import type { Senden } from '../kraefte/useFormular';
import type { PersonSchritte } from './usePersonSchritte';

const AbgleichVorschlagModal = lazy(() => import('../../personen/AbgleichVorschlagModal'));

/** Der Dialog von heute: Wer ist die vermisste Person unter denen, die da sind? */
export function BlickAbgleich({
  vermisst,
  gefundene,
  schritte,
  onSenden,
  onZu,
}: {
  vermisst: Person;
  gefundene: readonly Person[];
  schritte: PersonSchritte;
  onSenden: Senden;
  onZu: () => void;
}) {
  const [versuch, setVersuch] = useState<{ laeuft: boolean; fehler?: unknown }>({ laeuft: false });
  const send = async (gefundenId: number) => {
    const gefunden = gefundene.find((g) => g.id === gefundenId);
    if (!gefunden) return;
    setVersuch({ laeuft: true });
    try {
      await onSenden({
        vorgang: 'abgleich',
        send: () => schritte.schlageAbgleichVor(vermisst, gefunden),
        ablehnung: (grund) =>
          `${registrierAnzeige(vermisst.registrier_nr)}: Abgleich nicht vorgeschlagen: ${grund}`,
      });
      onZu();
    } catch (fehler) {
      setVersuch({ laeuft: false, fehler });
    }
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
