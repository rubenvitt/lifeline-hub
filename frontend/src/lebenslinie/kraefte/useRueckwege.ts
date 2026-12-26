import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, isVeraltet } from '../../api/client';
import type { Einheit, EinsatzFahrzeug } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useQuittung, useWithdrawQuittung } from '../bausteine';

/** So lange steht der Rückweg am Eintrag; so lange nimmt ihn auch der Server an. */
export const RUECKWEG_MS = 10 * 60_000;

export interface Rueckweg {
  /** Was geschah: „83-1: S2 → S3“. */
  text: string;
  /** Lehnt mit dem Grund ab. Quittung und Eintrag rufen dasselbe: Es läuft nur einmal. */
  zuruecknehmen: () => Promise<void>;
}

/** Was die Seite gerade zeigt; `undefined`, was es darin nicht gibt. */
export interface GezeigterStand {
  einheit: (id: number) => Einheit | undefined;
  /** `null`, solange die Fahrzeuge nicht geladen sind. */
  fahrzeug: ((id: number) => EinsatzFahrzeug | undefined) | null;
}

interface NeuerRueckweg {
  text: string;
  /** Steht noch, was der Schritt gesetzt hat? Sonst gibt es nichts mehr zurückzunehmen. */
  gilt: (stand: GezeigterStand) => boolean;
  /** Liefert einen eigenen Satz, wenn nicht alles zurückkam. */
  zuruecknehmen: () => Promise<string | void>;
}

interface Eintrag extends Rueckweg {
  person: number | undefined;
  /** Stand der Schritt schon einmal da? Gleich nach der Antwort kann noch der Stand davor kommen. */
  isGesehen: boolean;
  /** Das eigene Zurücknehmen ist unterwegs und ändert den Stand selbst. */
  isUnterwegs: () => boolean;
  gilt: NeuerRueckweg['gilt'];
  remove: () => void;
}

export interface Rueckwege {
  get: (key: string) => Rueckweg | undefined;
  /** Quittiert, was gerade geschah, und hält den Rückweg am Eintrag `key`; der letzte zählt. */
  add: (key: string, weg: NeuerRueckweg) => void;
  /**
   * Gegen jeden Stand, den die Seite zeigt: Hat ein anderer weiter geändert, geht der Rückweg samt
   * seiner Quittung, ohne neue Meldung.
   */
  check: (stand: GezeigterStand) => void;
}

/**
 * Was sich noch zurücknehmen lässt, je Eintrag und nur für die Person, die es getan hat. Es gilt,
 * solange die Seite steht: Den Beleg nennt der Server nur einmal.
 */
export function useRueckwege(): Rueckwege {
  const melde = useQuittung();
  const withdraw = useWithdrawQuittung();
  const person = useAuth().benutzer?.id;
  const [wege, setWege] = useState<ReadonlyMap<string, Eintrag>>(new Map());
  const uhren = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const laufende = uhren.current;
    return () => laufende.forEach(clearTimeout);
  }, []);

  const add = useCallback(
    (key: string, { text, gilt, zuruecknehmen }: NeuerRueckweg) => {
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
      const eintrag: Eintrag = {
        text,
        person,
        zuruecknehmen: () => (lauf ??= run()),
        isGesehen: false,
        isUnterwegs: () => lauf !== null,
        gilt,
        remove,
      };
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

  const check = useCallback(
    (stand: GezeigterStand) =>
      wege.forEach((eintrag) => {
        if (eintrag.isUnterwegs()) return;
        if (eintrag.gilt(stand)) eintrag.isGesehen = true;
        else if (eintrag.isGesehen) {
          eintrag.remove();
          withdraw(eintrag);
        }
      }),
    [wege, withdraw],
  );

  return useMemo(
    () => ({
      get: (key) => {
        const weg = wege.get(key);
        return weg?.person === person ? weg : undefined;
      },
      add,
      check,
    }),
    [wege, person, add, check],
  );
}
