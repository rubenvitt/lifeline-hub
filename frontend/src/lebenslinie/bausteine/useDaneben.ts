import { useEffect, useEffectEvent, type RefObject } from 'react';

/**
 * Ruft `onDaneben` bei einem Klick außerhalb von `flaeche`, solange `aktiv` gilt. Der Klick selbst
 * trifft trotzdem sein Ziel; mit `pointerdown` könnte es vorher unter dem Finger wegrücken.
 */
export function useDaneben(
  flaeche: RefObject<HTMLElement | null>,
  aktiv: boolean,
  onDaneben: () => void,
): void {
  const press = useEffectEvent((e: MouseEvent) => {
    if (!flaeche.current?.contains(e.target as Node)) onDaneben();
  });
  useEffect(() => {
    if (!aktiv) return;
    const listener = (e: MouseEvent) => press(e);
    document.addEventListener('click', listener, true);
    return () => document.removeEventListener('click', listener, true);
  }, [aktiv]);
}
