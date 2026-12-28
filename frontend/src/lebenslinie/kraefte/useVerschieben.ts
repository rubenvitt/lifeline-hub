import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { fehlerText } from '../../api/client';
import type { Einheit } from '../../api/types';
import { STAND_BLEIBT } from '../../kraefte/datenWeg';
import { istWirksam, quittungText, type Namen } from '../../kraefte/tafel/umgliedernKern';
import { useUmgliederSchritt } from '../../kraefte/tafel/useUmgliedern';
import { konfliktText, useAblehnungen } from '../bausteine';
import { einheitWeg, type Rueckwege } from './useRueckwege';
import type { VerschiebeSchritt } from './verschiebeZiele';

/** Eine Einheit ließ sich nicht verschieben. Mit `trotzdem` war ein anderer schneller. */
export interface VerschiebeFrage {
  einheitId: number;
  name: string;
  text: string;
  /** Der Schritt gegen genau den Stand, den `text` nennt. */
  trotzdem?: VerschiebeSchritt;
}

/** Unter diesem Vorgang meldet auch die offene Akte, was nicht ging (`useFormular`). */
export const VERSCHIEBEN = 'verschieben';

interface VerschiebenAngaben {
  einsatzId: number;
  namen: Namen;
  zeit: (utc: string) => string;
  wege: Rueckwege;
  /** Die Einheit im Seitenplatz: Dort steht, was nicht ging, sonst im Rahmen. */
  gewaehlt: number | null;
  /** Adresse ihrer Akte; bleibt über die Bilder dieselbe Funktion. */
  ziel: (einheitId: number) => string;
}

/**
 * Verschiebt eine Einheit, aus der Akte, von der Tafel oder gezogen: ein Weg
 * (`kraefte/tafel/useUmgliedern.ts`), eine Quittung, ein Rückweg am Eintrag. Je Einheit läuft ein
 * Schritt, auch ihr Zurücknehmen und Entlassen zählen; zwei verschiedene gehen nebeneinander hinaus.
 */
export function useVerschieben({
  einsatzId,
  namen,
  zeit,
  wege,
  gewaehlt,
  ziel,
}: VerschiebenAngaben) {
  const [fragen, setFragen] = useState<ReadonlyMap<number, VerschiebeFrage>>(new Map());
  const { melde, raeume } = useAblehnungen();

  /** Die offene Akte; ist die Seite verlassen, ist es keine mehr. */
  const offen = useRef<number | null>(null);
  useLayoutEffect(() => {
    offen.current = gewaehlt;
    return () => {
      offen.current = null;
    };
  }, [gewaehlt]);

  const closeFrage = useCallback(
    (einheitId: number) =>
      setFragen((alle) => {
        if (!alle.has(einheitId)) return alle;
        const ohne = new Map(alle);
        ohne.delete(einheitId);
        return ohne;
      }),
    [],
  );
  /** Ein späterer Schritt gelang: Weder in der Akte noch im Rahmen steht, dass es nicht ging. */
  const clear = useCallback(
    (einheitId: number) => {
      closeFrage(einheitId);
      raeume(ziel(einheitId), VERSCHIEBEN);
    },
    [closeFrage, raeume, ziel],
  );

  /** Offen meldet es die Akte selbst (`useFormular`), sonst sähe es niemand. */
  const ask = (frage: VerschiebeFrage) => {
    const { einheitId } = frage;
    setFragen((alle) => new Map(alle).set(einheitId, frage));
    if (offen.current !== einheitId)
      melde({ text: ablehnungText(frage), ziel: ziel(einheitId), vorgang: VERSCHIEBEN });
  };

  const { run, runZurueck, version } = useUmgliederSchritt(
    einsatzId,
    namen,
    (fremd, s) => {
      const schritt = s as VerschiebeSchritt;
      // Steht sie schon, wo sie hinsollte, gibt es nichts zu entscheiden.
      if (fremd.wert === schritt.nach) raeume(ziel(schritt.eid), VERSCHIEBEN);
      else
        ask({
          einheitId: schritt.eid,
          name: schritt.name,
          text: konfliktText(
            {
              von: fremd.vermerk?.von ?? undefined,
              um: fremd.vermerk && zeit(fremd.vermerk.at),
            },
            fremd.anzeige ??
              (schritt.art === 'abschnitt' ? 'ohne Abschnitt' : 'keiner Einheit unterstellt'),
          ),
          trotzdem: { ...schritt, von: fremd.wert as number | null },
        });
      return 'offen';
    },
    STAND_BLEIBT,
  );

  const move = async (schritt: VerschiebeSchritt) => {
    const { eid } = schritt;
    if (wege.isBelegt(einheitWeg(eid)) || !istWirksam(schritt)) return;
    closeFrage(eid);
    const isAn = (e: Einheit | undefined, platz: number | null) =>
      e !== undefined &&
      ((schritt.art === 'abschnitt' ? e.abschnitt_id : e.ueber_einheit_id) ?? null) === platz;
    try {
      await wege.track(einheitWeg(eid), async () => {
        if ((await run(schritt)) !== 'gespeichert') return;
        clear(eid);
        wege.add(einheitWeg(eid), {
          text: quittungText(schritt, namen),
          gilt: ({ einheit }) => isAn(einheit(eid), schritt.nach),
          davor: ({ einheit }) => isAn(einheit(eid), schritt.von),
          zuruecknehmen: async () => {
            await runZurueck(schritt);
            clear(eid);
          },
        });
      });
    } catch (e) {
      ask({ einheitId: eid, name: schritt.name, text: `Nicht verschoben: ${fehlerText(e)}` });
    }
  };

  return { move, fragen, closeFrage, clear, version };
}

/** Im Rahmen, wo die Einheit nicht danebensteht: „San-Zug nicht verschoben: Von Meyer um …“. */
export const ablehnungText = ({ name, text, trotzdem }: VerschiebeFrage) =>
  trotzdem ? `${name} nicht verschoben: ${text}` : `${name}: ${text}`;

/** Für „Trotzdem …“: „nach Nord“. */
export const wohinText = ({ art, nach }: VerschiebeSchritt, namen: Namen): string => {
  if (nach === null) return art === 'abschnitt' ? 'ohne Abschnitt' : 'keiner Einheit unterstellen';
  return `nach ${art === 'abschnitt' ? namen.abschnitt(nach) : namen.einheit(nach)}`;
};
