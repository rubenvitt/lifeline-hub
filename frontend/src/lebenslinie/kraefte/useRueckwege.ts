import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, isVeraltet } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { useQuittung } from '../bausteine';

/** So lange steht der Rückweg am Eintrag; so lange nimmt ihn auch der Server an. */
export const RUECKWEG_MS = 10 * 60_000;

export interface Rueckweg {
  /** Was geschah: „83-1: S2 → S3“. */
  text: string;
  /** Lehnt mit dem Grund ab. Quittung und Eintrag rufen dasselbe: Es läuft nur einmal. */
  zuruecknehmen: () => Promise<void>;
}

interface NeuerRueckweg {
  text: string;
  /** Liefert einen eigenen Satz, wenn nicht alles zurückkam. */
  zuruecknehmen: () => Promise<string | void>;
}

interface Eintrag extends Rueckweg {
  person: number | undefined;
}

export interface Rueckwege {
  get: (key: string) => Rueckweg | undefined;
  /** Quittiert, was gerade geschah, und hält den Rückweg am Eintrag `key`; der letzte zählt. */
  add: (key: string, weg: NeuerRueckweg) => void;
}

/**
 * Was sich noch zurücknehmen lässt, je Eintrag und nur für die Person, die es getan hat. Es gilt,
 * solange die Seite steht: Den Beleg nennt der Server nur einmal.
 */
export function useRueckwege(): Rueckwege {
  const melde = useQuittung();
  const person = useAuth().benutzer?.id;
  const [wege, setWege] = useState<ReadonlyMap<string, Eintrag>>(new Map());
  const uhren = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const laufende = uhren.current;
    return () => laufende.forEach(clearTimeout);
  }, []);

  const add = useCallback(
    (key: string, { text, zuruecknehmen }: NeuerRueckweg) => {
      const remove = () =>
        setWege((alle) => {
          if (alle.get(key) !== eintrag) return alle;
          const ohne = new Map(alle);
          ohne.delete(key);
          return ohne;
        });
      let lauf: Promise<void> | null = null;
      const run = async () => {
        try {
          const satz = await zuruecknehmen();
          remove();
          // Ersetzt die Quittung mit dem Rückweg, wenn sie noch steht.
          melde({ text: satz ?? `Zurückgenommen: ${text}` });
        } catch (e) {
          lauf = null;
          throw isVeraltet(e) ? new ApiError(409, 'inzwischen geändert') : e;
        }
      };
      const eintrag: Eintrag = { text, person, zuruecknehmen: () => (lauf ??= run()) };
      setWege((alle) => new Map(alle).set(key, eintrag));
      melde(eintrag);
      const uhr = setTimeout(() => {
        uhren.current.delete(uhr);
        remove();
      }, RUECKWEG_MS);
      uhren.current.add(uhr);
    },
    [melde, person],
  );

  return useMemo(
    () => ({
      get: (key) => {
        const weg = wege.get(key);
        return weg?.person === person ? weg : undefined;
      },
      add,
    }),
    [wege, person, add],
  );
}
