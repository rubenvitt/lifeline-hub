import { useEffect, useRef, useState } from 'react';
import { fehlerText } from '../../api/client';
import { istWirksam, quittungText, type Namen } from '../../kraefte/tafel/umgliedernKern';
import { useUmgliederSchritt } from '../../kraefte/tafel/useUmgliedern';
import { konfliktText, useAblehnungen } from '../bausteine';
import type { Rueckwege } from './useRueckwege';
import type { VerschiebeSchritt } from './verschiebeZiele';

/** Eine Einheit ließ sich nicht verschieben. Mit `trotzdem` war ein anderer schneller. */
export interface VerschiebeFrage {
  einheitId: number;
  text: string;
  /** Der Schritt gegen genau den Stand, den `text` nennt. */
  trotzdem?: VerschiebeSchritt;
}

export const einheitWeg = (einheitId: number) => `einheit-${einheitId}`;

interface VerschiebenAngaben {
  einsatzId: number;
  namen: Namen;
  zeit: (utc: string) => string;
  wege: Rueckwege;
  /** Die Einheit im Seitenplatz: Dort steht, was nicht ging, sonst im Rahmen. */
  gewaehlt: number | null;
  /** Adresse ihrer Akte. */
  ziel: (einheitId: number) => string;
}

/**
 * Verschiebt eine Einheit, aus der Akte, von der Tafel oder gezogen: ein Weg
 * (`kraefte/tafel/useUmgliedern.ts`), eine Quittung, ein Rückweg am Eintrag.
 */
export function useVerschieben({
  einsatzId,
  namen,
  zeit,
  wege,
  gewaehlt,
  ziel,
}: VerschiebenAngaben) {
  const [frage, setFrage] = useState<VerschiebeFrage | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  /** Hält auch zwischen zwei Drücken vor dem nächsten Bild. */
  const unterwegs = useRef(false);
  const { melde } = useAblehnungen();

  const { run, runZurueck, version } = useUmgliederSchritt(einsatzId, namen, (fremd, s) => {
    const schritt = s as VerschiebeSchritt;
    // Steht sie schon, wo sie hinsollte, gibt es nichts zu entscheiden.
    if (fremd.wert !== schritt.nach)
      setFrage({
        einheitId: schritt.eid,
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
  });

  const move = async (schritt: VerschiebeSchritt) => {
    if (unterwegs.current || !istWirksam(schritt)) return;
    unterwegs.current = true;
    setLaeuft(true);
    setFrage(null);
    try {
      if ((await run(schritt)) === 'gespeichert')
        wege.add(einheitWeg(schritt.eid), {
          text: quittungText(schritt, namen),
          zuruecknehmen: async () => {
            await runZurueck(schritt);
          },
        });
    } catch (e) {
      setFrage({ einheitId: schritt.eid, text: `Nicht verschoben: ${fehlerText(e)}` });
    } finally {
      unterwegs.current = false;
      setLaeuft(false);
    }
  };

  // Ist ihre Akte nicht offen, sähe es niemand. Offen meldet es die Akte selbst (`useFormular`).
  const offen = useRef(gewaehlt);
  offen.current = gewaehlt;
  useEffect(() => {
    if (!frage || offen.current === frage.einheitId) return;
    melde({ text: ablehnungText(frage, namen), ziel: ziel(frage.einheitId) });
    // Nur bei einer neuen Frage: Was jemand im Rahmen geschlossen hat, kommt nicht wieder.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frage]);

  return { move, frage, closeFrage: () => setFrage(null), laeuft, version };
}

/** Im Rahmen, wo die Einheit nicht danebensteht: „San-Zug nicht verschoben: Von Meyer um …“. */
export const ablehnungText = ({ einheitId, text, trotzdem }: VerschiebeFrage, namen: Namen) =>
  trotzdem
    ? `${namen.einheit(einheitId)} nicht verschoben: ${text}`
    : `${namen.einheit(einheitId)}: ${text}`;
