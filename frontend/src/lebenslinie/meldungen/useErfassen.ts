import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import type { EinsatzAnzeige } from '../../api/types';
import { einsatzRechteGrund, modulSperre } from '../../components/nurAnsicht';
import { modulName } from '../../einsatz/modulRegistry';
import { darfBeantragen, darfErfassungBeantragen } from '../../einsatz/schreibrecht';
import { useModulFreigabenStand, useSprungSperre } from '../../einsatz/useSprungSperre';
import { useLinkAuftrag } from '../../routing/useLinkAuftrag';
import { PLATZ_ANGABEN, type ErfassenArt, type MeldungenAdresse } from './useMeldungenAdresse';

/** Warum die Person so eine nicht erfassen darf; `null`: Sie darf. `undefined`: Noch weiß es niemand. */
type Grund = string | null | undefined;

/**
 * Ob „Meldung erfassen“ geht, und was die Adresse dazu verlangt. `?neu=1` (Sprungpalette) öffnet das
 * Formular, sobald das Recht feststeht, und zwar einmal: Es ist danach immer aus der Adresse, und eine
 * später erteilte Freigabe öffnet nichts nach.
 */
export function useErfassen(
  einsatzId: number,
  { data: einsatz, isLoading }: Pick<UseQueryResult<EinsatzAnzeige>, 'data' | 'isLoading'>,
  /** Was in dieser Sicht erfasst wird. */
  art: ErfassenArt,
  { erfassen }: Pick<MeldungenAdresse, 'erfassen'>,
) {
  const isGesperrt = useSprungSperre(einsatzId)('meldungen');
  const { freigaben, gescheitert } = useModulFreigabenStand(einsatzId);
  const hasFreigaben = freigaben !== undefined || gescheitert;

  const getGrund = (was: ErfassenArt): Grund => {
    if (isLoading) return undefined;
    if (!einsatz) return 'Einsatz nicht geladen';
    // Die Seite der Meldungen steht nur, wo das Modul frei ist; die der Lage auch ohne.
    if (was === 'meldung')
      return darfErfassungBeantragen(einsatz, 'meldungen')
        ? null
        : einsatzRechteGrund(einsatz, 'meldungen', 'record');
    if (!hasFreigaben) return undefined;
    if (isGesperrt) return modulSperre([modulName('meldungen')]);
    return darfBeantragen(einsatz, 'meldungen') ? null : einsatzRechteGrund(einsatz, 'meldungen');
  };
  const grund = getGrund(art);
  const isVerwehrt = erfassen !== null && typeof getGrund(erfassen) === 'string';

  const [suche] = useSearchParams();
  const neu = useLinkAuftrag();
  useEffect(() => {
    if (suche.get('neu') !== '1' || neu.verbraucht() || grund === undefined) return;
    neu.weiter((p) => {
      p.delete('neu');
      if (grund !== null) return;
      for (const name of PLATZ_ANGABEN) p.delete(name);
      p.set('erfassen', art);
    });
  }, [suche, neu, grund, art]);
  const { raeume } = neu;
  useEffect(() => {
    if (isVerwehrt) raeume('erfassen');
  }, [isVerwehrt, raeume]);

  return {
    /** Der Grund der Sperre an der Haupttaste. */
    gesperrt: grund ?? undefined,
    isLadend: grund === undefined,
    /** Steht das Formular offen, und darf die Person es sehen? */
    offen: erfassen !== null && getGrund(erfassen) === null ? erfassen : null,
  };
}
