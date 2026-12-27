import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, isVeraltet } from '../../api/client';
import type { Einheit, EinsatzFahrzeug } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useHoldQuittung, useQuittung, useWithdrawQuittung } from '../bausteine';

/** So lange steht der Rückweg am Eintrag; so lange nimmt ihn auch der Server an. */
export const RUECKWEG_MS = 10 * 60_000;

export interface Rueckweg {
  /** Was geschah: „83-1: S2 → S3“. */
  text: string;
  /** Lehnt mit dem Grund ab. Quittung und Eintrag rufen dasselbe: Es läuft nur einmal. */
  zuruecknehmen: () => Promise<void>;
}

/** Ein Stand, gegen den ein Rückweg geprüft wird; `undefined`, was es darin nicht gibt. */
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
   * Führt einen eigenen Schritt am Eintrag `key` aus. Bis er zu Ende ist, sagt die vorauseilende
   * Anzeige nichts über den Rückweg davor: Er kann noch scheitern. So lange ist der gesperrt, auch
   * in der Quittung.
   */
  track: <T>(key: string, send: () => Promise<T>) => Promise<T>;
  /** Läuft am Eintrag `key` ein eigener Schritt? */
  isBelegt: (key: string) => boolean;
  /** Wie oft an `key` ein Zurücknehmen gelang. Danach ist überholt, was davor scheiterte. */
  zurueckgenommen: (key: string) => number;
  /**
   * Nach jeder Änderung, mit dem Stand von jetzt und dem, der dasteht: Steht das Ergebnis in
   * keinem mehr, geht der Rückweg samt seiner Quittung, ohne neue Meldung.
   */
  check: (...staende: GezeigterStand[]) => void;
}

/**
 * Was sich noch zurücknehmen lässt, je Eintrag und nur für die Person, die es getan hat. Es gilt,
 * solange die Seite steht: Den Beleg nennt der Server nur einmal.
 */
export function useRueckwege(): Rueckwege {
  const melde = useQuittung();
  const withdraw = useWithdrawQuittung();
  const hold = useHoldQuittung();
  const person = useAuth().benutzer?.id;
  const [wege, setWege] = useState<ReadonlyMap<string, Eintrag>>(new Map());
  /** An welchen Einträgen eigene Schritte laufen. Als Zustand: Nach dem letzten prüft die Seite neu. */
  const [laufende, setLaufende] = useState<readonly { key: string }[]>([]);
  const [erfolge, setErfolge] = useState<ReadonlyMap<string, number>>(new Map());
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
          setErfolge((alle) => new Map(alle).set(key, (alle.get(key) ?? 0) + 1));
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
      melde({ text, zuruecknehmen: eintrag.zuruecknehmen, sache: key });
      const uhr = setTimeout(() => {
        uhren.current.delete(uhr);
        remove();
      }, RUECKWEG_MS);
      uhren.current.add(uhr);
    },
    [melde, person],
  );

  const track = useCallback(
    async <T>(key: string, send: () => Promise<T>) => {
      const schritt = { key };
      setLaufende((alle) => [...alle, schritt]);
      const release = hold(key);
      try {
        return await send();
      } finally {
        setLaufende((alle) => alle.filter((s) => s !== schritt));
        release();
      }
    },
    [hold],
  );

  const check = useCallback(
    (...staende: GezeigterStand[]) =>
      wege.forEach((eintrag, key) => {
        if (eintrag.isUnterwegs() || laufende.some((s) => s.key === key)) return;
        if (staende.some(eintrag.gilt)) eintrag.isGesehen = true;
        else if (eintrag.isGesehen) {
          eintrag.remove();
          withdraw(eintrag);
        }
      }),
    [wege, laufende, withdraw],
  );

  return useMemo(
    () => ({
      get: (key) => {
        const weg = wege.get(key);
        return weg?.person === person ? weg : undefined;
      },
      add,
      track,
      isBelegt: (key) => laufende.some((s) => s.key === key),
      zurueckgenommen: (key) => erfolge.get(key) ?? 0,
      check,
    }),
    [wege, person, laufende, erfolge, add, track, check],
  );
}
