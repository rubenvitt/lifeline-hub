import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { uhrzeit } from '../../anzeige/zeitDarstellung';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { legeErinnerungAn } from '../../api/erinnerungen';
import { einsatzKeys } from '../../api/queryKeys';
import type { EtbEintragAnzeige } from '../../api/types';
import { bezugKennung } from '../../erinnerung/bezugWort';
import { serverJetzt } from '../../offline/serveruhr';
import { etbPfad } from '../../routing/deeplinks';
import { Taste, useQuittung } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { useFormular } from '../kraefte/useFormular';
import { useHandlung } from '../kraefte/useHandlung';

const MINUTEN = [15, 30, 60];
const TITEL_MAX = 80;

function buildTitel(e: EtbEintragAnzeige): string {
  const ganz = `${bezugKennung('etb', e.lfd_nr)}: ${e.inhalt.replace(/\s+/g, ' ').trim()}`;
  return ganz.length > TITEL_MAX ? `${ganz.slice(0, TITEL_MAX - 1)}…` : ganz;
}

/**
 * Legt Erinnerungen an einen Eintrag an. Der Grund einer Ablehnung steht am Eintrag, und ist er schon
 * zu, im Rahmen; „Öffnen“ führt zurück.
 */
export function useErinnerung(
  einsatzId: number,
  eintrag: EtbEintragAnzeige,
  konventionen: AnzeigeKonventionen,
) {
  const qc = useQueryClient();
  const melde = useQuittung();
  const { wege } = useSchritte();
  const { senden } = useFormular({
    ziel: etbPfad(einsatzId, { eintrag: eintrag.id }),
    hasFehler: false,
  });
  const { run, laeuftAn, grundVon } = useHandlung(wege, senden);
  const sachen = [`erinnerung-etb-${eintrag.id}`];
  return {
    laeuft: laeuftAn(sachen),
    grund: grundVon('erinnern'),
    lege: (minuten: number) =>
      void run({
        vorgang: 'erinnern',
        sachen,
        betrifft: () => sachen,
        send: async () => {
          const faellig = alsBackendZeit(serverJetzt().add(minuten, 'minute'));
          await legeErinnerungAn(einsatzId, {
            titel: buildTitel(eintrag),
            faellig_at: faellig,
            bezug_typ: 'etb',
            bezug_id: eintrag.id,
          });
          melde({
            text: `Erinnerung an Nr. ${eintrag.lfd_nr} um ${uhrzeit(faellig, konventionen)}`,
          });
          void qc.invalidateQueries({ queryKey: einsatzKeys.erinnerungen(einsatzId) });
        },
        scheitert: `Erinnerung an Nr. ${eintrag.lfd_nr} nicht angelegt`,
      }),
  };
}

type Erinnerung = ReturnType<typeof useErinnerung>;

/**
 * Die festen Fristen. Sie bleiben nach dem Druck stehen: Rückte alles hoch, träfe der zweite eines
 * Doppeldrucks die nächste Zeile.
 */
export function EtbFristen({ erinnerung: { laeuft, lege } }: { erinnerung: Erinnerung }) {
  const reihe = useRef<HTMLDivElement>(null);
  // Unter dem letzten Eintrag gingen sie sonst hinter der unteren Leiste auf.
  useEffect(() => {
    reihe.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
  }, []);
  return (
    <div ref={reihe} className="ll-etb-tasten" role="group" aria-label="Erinnern">
      {MINUTEN.map((minuten) => (
        <Taste
          key={minuten}
          laeuft={laeuft}
          onClick={() => lege(minuten)}
        >{`in ${minuten} Minuten`}</Taste>
      ))}
    </div>
  );
}
