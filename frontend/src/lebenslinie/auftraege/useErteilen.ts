import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import type { EinsatzAnzeige } from '../../api/types';
import { einsatzRechteGrund, modulSperre } from '../../components/nurAnsicht';
import { modulName } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben } from '../../einsatz/schreibrecht';
import type { SprungSperreStand } from '../../einsatz/useSprungSperre';
import { useLinkAuftrag } from '../../routing/useLinkAuftrag';
import { PLATZ_ANGABEN, type AuftraegeAdresse } from './useAuftraegeAdresse';

/** Warum die Person so keinen erteilen darf; `null`: Sie darf. `undefined`: Noch weiß es niemand. */
type Grund = string | null | undefined;

/**
 * Ob „Auftrag erteilen“ geht, und was die Adresse dazu verlangt. `?neu=1` (Sprungpalette) öffnet das
 * Formular, sobald das Recht feststeht, und zwar einmal: Es ist danach immer aus der Adresse, und eine
 * später erteilte Freigabe öffnet nichts nach.
 */
export function useErteilen(
  { data: einsatz, isLoading }: Pick<UseQueryResult<EinsatzAnzeige>, 'data' | 'isLoading'>,
  meldungenStand: SprungSperreStand,
  { erteilen, isEntwerfen }: Pick<AuftraegeAdresse, 'erteilen' | 'isEntwerfen'>,
) {
  const getGrund = (module: readonly ('auftraege' | 'meldungen')[]): Grund => {
    if (isLoading) return undefined;
    if (!einsatz) return 'Einsatz nicht geladen';
    const verwehrt = module.find((m) => !darfImEinsatzSchreiben(einsatz, m));
    return verwehrt ? einsatzRechteGrund(einsatz, verwehrt) : null;
  };
  const grund = getGrund(['auftraege']);
  /** Er geht über die Route der Meldung, und die gehört zu deren Modul. */
  const grundAusMeldung: Grund =
    meldungenStand === 'unbekannt'
      ? undefined
      : meldungenStand === 'gesperrt'
        ? modulSperre([modulName('meldungen')])
        : getGrund(['auftraege', 'meldungen']);
  const grundOffen = erteilen === 'frei' ? grund : grundAusMeldung;
  const isVerwehrt = erteilen !== null && typeof grundOffen === 'string';

  const [suche] = useSearchParams();
  const neu = useLinkAuftrag();
  useEffect(() => {
    if (suche.get('neu') === null || neu.verbraucht() || grund === undefined) return;
    neu.weiter((p) => {
      const isGemeint = p.get('neu') === '1';
      p.delete('neu');
      if (grund !== null || !isGemeint) return;
      for (const name of PLATZ_ANGABEN) p.delete(name);
      p.set('erteilen', 'frei');
    });
  }, [suche, neu, grund]);
  const { raeume } = neu;
  useEffect(() => {
    if (isVerwehrt) raeume('erteilen');
  }, [isVerwehrt, raeume]);
  // Einen Befehl entwirft, wer Aufträge erteilen darf: Beide gehören zu demselben Modul.
  const isEntwerfenVerwehrt = isEntwerfen && typeof grund === 'string';
  useEffect(() => {
    if (isEntwerfenVerwehrt) raeume('entwerfen');
  }, [isEntwerfenVerwehrt, raeume]);

  return {
    /** Der Grund der Sperre an der Haupttaste. */
    gesperrt: grund ?? undefined,
    isLadend: grund === undefined,
    /** Darf die Person ihn aus einer Meldung erteilen? */
    darfAusMeldung: grundAusMeldung === null,
    /** Steht das Formular offen, und darf die Person es sehen? */
    offen: erteilen !== null && grundOffen === null ? erteilen : null,
    isEntwerfen: isEntwerfen && grund === null,
  };
}
