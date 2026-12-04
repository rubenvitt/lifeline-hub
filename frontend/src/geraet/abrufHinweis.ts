import { useCallback, useEffect, useRef, useState } from 'react';
import { spieleAlarmTon } from '../alarm/alarmTon';

/** Dauer der Vibration in Millisekunden: kurz, ein Stoß wie beim Auftrag (`auftragsVibration.ts`). */
export const ABRUF_VIBRATION_MS = 200;

/**
 * Kennungen, die neu unter „Abgerufen“ stehen. `bekannt === null` ist der erste geladene Stand:
 * dann gibt es nichts Neues, die Abrufe waren schon da.
 */
export function neueAbrufe(
  bekannt: ReadonlySet<number> | null,
  aktuell: readonly number[],
): number[] {
  if (bekannt === null) return [];
  return aktuell.filter((id) => !bekannt.has(id));
}

/**
 * Hinweis am Tablet des Bereitstellungsraums auf einen neuen Abruf (LLH-2277, Stelle 2b; Spec
 * `benachrichtigungen`, „Gekoppelte Geräte bleiben still“, zweite Ausnahme): eine kurze
 * Vibration, ein kurzer Ton (Stufe `dezent`, das Stummschalten gilt) und die neue Zeile
 * hervorgehoben, bis jemand sie antippt. Nur auf dem Gerät der Ansicht Bereitstellungsraum
 * (`aktiv`); was beim Laden schon abgerufen ist, meldet sich nicht, ein eigener Abruf auch nicht.
 *
 * `ids` sind die Zeilen unter „Abgerufen“ (`abrufZeilenId`), `undefined`, solange nichts geladen
 * ist. Ein Gerät ohne Vibration (iOS, Desktop) bekommt nur Ton und Zeile.
 */
export function useAbrufHinweis(aktiv: boolean, ids: readonly number[] | undefined) {
  const bekannt = useRef<Set<number> | null>(null);
  const eigene = useRef<Set<number>>(new Set());
  const [hervorgehoben, setHervorgehoben] = useState<ReadonlySet<number>>(() => new Set());

  useEffect(() => {
    if (!aktiv || !ids) return;
    const neu = neueAbrufe(bekannt.current, ids).filter((id) => !eigene.current.has(id));
    bekannt.current = new Set(ids);
    const da = new Set(ids);
    setHervorgehoben((alt) => {
      const bleibt = [...alt].filter((id) => da.has(id));
      if (neu.length === 0 && bleibt.length === alt.size) return alt;
      return new Set([...bleibt, ...neu]);
    });
    if (neu.length === 0) return;
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(ABRUF_VIBRATION_MS);
    }
    spieleAlarmTon('dezent');
  }, [aktiv, ids]);

  /** Angetippt: die Zeile ist gesehen. */
  const gesehen = useCallback((id: number) => {
    setHervorgehoben((alt) => {
      if (!alt.has(id)) return alt;
      const rest = new Set(alt);
      rest.delete(id);
      return rest;
    });
  }, []);

  /** Ein Abruf von diesem Gerät selbst meldet sich nicht. */
  const merkeEigenen = useCallback((id: number) => {
    eigene.current.add(id);
  }, []);

  return { hervorgehoben, gesehen, merkeEigenen };
}
