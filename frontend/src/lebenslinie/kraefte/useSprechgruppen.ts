import { useQueryClient } from '@tanstack/react-query';
import { loeseEinheitSprechgruppe, ordneEinheitSprechgruppeZu } from '../../api/einheiten';
import { einsatzKeys } from '../../api/queryKeys';
import { legeEinsatzSprechgruppeAn } from '../../api/sprechgruppen';
import type { Betriebsart, Einheit, Sprechgruppe } from '../../api/types';
import { useQuittung } from '../bausteine';
import type { AngabenLage } from './AkteAngabe';
import { useHandlung } from './useHandlung';
import { useReload } from './useReload';
import { funkWeg, type GezeigterStand } from './useRueckwege';

/**
 * Sprechgruppen der Einheit zuordnen und lösen. Jede geht für sich hinaus und ist am Server
 * wiederholbar: Ordnet ein anderer zugleich eine zu, bleibt sie stehen.
 */
export function useSprechgruppen({
  einsatzId,
  einheit,
  wege,
  onSenden,
}: Pick<AngabenLage, 'einsatzId' | 'einheit' | 'wege' | 'onSenden'>) {
  const queryClient = useQueryClient();
  const melde = useQuittung();
  const reload = useReload(einsatzId);
  const { run, gruende } = useHandlung(wege, onSenden);
  const weg = funkWeg(einheit.id);
  const sacheVon = (s: Sprechgruppe) => `${weg}-gruppe-${s.id}`;

  const set = async (s: Sprechgruppe, soll: boolean) => {
    await (soll ? ordneEinheitSprechgruppeZu : loeseEinheitSprechgruppe)(
      einsatzId,
      einheit.id,
      s.id,
    );
    queryClient.setQueryData<Einheit[]>(einsatzKeys.einheiten(einsatzId), (alt) =>
      alt?.map((e) => {
        if (e.id !== einheit.id) return e;
        const ohne = e.sprechgruppen.filter((x) => x.id !== s.id);
        return { ...e, sprechgruppen: soll ? [...ohne, s] : ohne };
      }),
    );
    void reload();
  };
  const tu = async (s: Sprechgruppe, soll: boolean) => {
    await set(s, soll);
    const isAn = ({ einheit: get }: GezeigterStand) =>
      get(einheit.id)?.sprechgruppen.some((x) => x.id === s.id);
    wege.add(weg, {
      text: soll ? `${s.bezeichnung} zugeordnet` : `${s.bezeichnung} gelöst`,
      gilt: (stand) => isAn(stand) === soll,
      davor: (stand) => isAn(stand) === !soll,
      betrifft: [sacheVon(s)],
      zuruecknehmen: () => set(s, !soll),
    });
  };

  const wechsle = (s: Sprechgruppe, soll: boolean) =>
    run({
      vorgang: sacheVon(s),
      sachen: [weg],
      betrifft: () => [sacheVon(s)],
      send: () => tu(s, soll),
      scheitert: `${s.bezeichnung} nicht ${soll ? 'zugeordnet' : 'gelöst'}`,
    });

  return {
    laeuft: wege.isBelegt(weg),
    gruende,
    add: (s: Sprechgruppe) => wechsle(s, true),
    remove: (s: Sprechgruppe) => wechsle(s, false),
    /** Legt sie im Einsatz an und ordnet sie zu. Scheitert nur das Zweite, steht sie danach zur Wahl. */
    create: (bezeichnung: string, betriebsart: Betriebsart) => {
      let sache = `${weg}-neu-${bezeichnung}`;
      return run({
        vorgang: sache,
        sachen: [weg],
        betrifft: () => [sache],
        send: async () => {
          const neu = await legeEinsatzSprechgruppeAn(einsatzId, { bezeichnung, betriebsart });
          queryClient.setQueryData<Sprechgruppe[]>(einsatzKeys.sprechgruppen(einsatzId), (alt) =>
            alt ? [...alt, neu] : alt,
          );
          sache = sacheVon(neu);
          // Zurück bliebe die angelegte Sprechgruppe im Einsatz stehen.
          await set(neu, true);
          melde({ text: `${bezeichnung} zugeordnet` });
        },
        scheitert: `${bezeichnung} nicht zugeordnet`,
      });
    },
  };
}

/** Was {@link useSprechgruppen} tut. */
export type SprechgruppenSchritte = ReturnType<typeof useSprechgruppen>;
