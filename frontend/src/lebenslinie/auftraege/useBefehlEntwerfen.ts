import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { useQueryClient } from '@tanstack/react-query';
import { alsBackendZeit } from '../../anzeige/zeitEingabe';
import { ladeBefehl, legeBefehlAn, listeBefehle, type NeuerBefehl } from '../../api/befehle';
import { fehlerText } from '../../api/client';
import { einsatzKeys } from '../../api/queryKeys';
import type { BefehlAnzeige, BefehlKopf } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { serverJetzt } from '../../offline/serveruhr';
import { isUngewiss } from '../bausteine';
import { readFrisch } from '../kraefte/readFrisch';
import { UHR_SPIEL_MIN } from './neuerAuftragKern';
import { isEntschieden } from './useAuftragErteilen';
import { useBefehlSpeicher } from './useBefehlSpeicher';

dayjs.extend(utc);

/** Ein Versuch ohne Antwort: Welche Befehle es davor schon gab, und wann er hinausging. */
export interface Versuch {
  daten: Pick<NeuerBefehl, 'vorlage' | 'titel'>;
  bekannt: readonly number[];
  seit: string;
}

export class EntwurfUngewiss extends Error {
  readonly versuch: Versuch;
  constructor(grund: string, versuch: Versuch) {
    super(
      `Ungewiss, ob angelegt: ${grund}. Vor dem nächsten Senden sieht die Seite noch einmal nach.`,
    );
    this.versuch = versuch;
  }
}

/**
 * Legt den Entwurf an. Der Server nähme denselben zweimal an; nach einer verlorenen Antwort sieht deshalb
 * ein frisch geladener Stand nach, gleich und noch einmal, bevor wieder derselbe hinausgeht.
 */
export function useBefehlEntwerfen(einsatzId: number) {
  const queryClient = useQueryClient();
  const person = useAuth().benutzer?.id;
  const { show, thenReload } = useBefehlSpeicher(einsatzId);
  const queryKey = einsatzKeys.befehle(einsatzId);

  /** Gibt es ihn? Lehnt mit `EntwurfUngewiss` ab, wenn es niemand sagen kann. */
  const findAngekommenen = async (
    v: Versuch,
    grund: string,
  ): Promise<BefehlAnzeige | undefined> => {
    const ungewiss = new EntwurfUngewiss(grund, v);
    const alle = await readFrisch(
      queryClient,
      { queryKey, queryFn: () => listeBefehle(einsatzId) },
      ungewiss,
    );
    const ab = alsBackendZeit(dayjs.utc(v.seit).subtract(UHR_SPIEL_MIN, 'minute'));
    const da = alle.find(
      (b) =>
        b.status === 'entwurf' &&
        b.ersteller_id === person &&
        b.titel === v.daten.titel &&
        b.vorlage === v.daten.vorlage &&
        b.erstellt_at >= ab &&
        !v.bekannt.includes(b.id),
    );
    if (!da) return undefined;
    const { id } = da;
    return readFrisch(
      queryClient,
      {
        queryKey: einsatzKeys.befehl(einsatzId, id),
        queryFn: () => ladeBefehl(einsatzId, id),
      },
      ungewiss,
    );
  };

  return thenReload(
    async (daten: Versuch['daten'], davor: Versuch | null): Promise<BefehlAnzeige> => {
      if (davor && davor.daten.titel === daten.titel && davor.daten.vorlage === daten.vorlage) {
        const da = await findAngekommenen(davor, 'Die Befehle laden nicht');
        if (da) return show(da);
      }
      const versuch: Versuch = {
        daten,
        bekannt: (queryClient.getQueryData<BefehlKopf[]>(queryKey) ?? []).map((b) => b.id),
        seit: alsBackendZeit(serverJetzt()),
      };
      try {
        return show(await legeBefehlAn(einsatzId, daten));
      } catch (e) {
        if (isEntschieden(e)) throw e;
        const grund = isUngewiss(e) ? 'Keine Antwort' : fehlerText(e);
        const da = await findAngekommenen(versuch, grund);
        if (da) return show(da);
        throw new EntwurfUngewiss(grund, versuch);
      }
    },
  );
}
