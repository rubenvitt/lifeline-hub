import { useEffect, useEffectEvent } from 'react';
import { istEingabefeld } from '../../alarm/useEingangshinweis';

/** Hier gilt jede Taste dem Bauteil selbst, oder eine Rückfrage wartet auf ihre Antwort. */
const EIGENE = '[role="menu"], [role="dialog"], [role="listbox"], dialog';
const GEDRUECKT = 'button, a, summary';
const FRAGE = '.ll-rueckfrage-frage:not(.ll-rueckfrage-fehler)';

/**
 * Tastenkürzel, solange der Fokus in `flaeche` steht. Nie in Feldern, Menüs und Fenstern, nie mit Strg,
 * Alt oder Meta, und nicht, solange dort eine Rückfrage offen ist: Wer Kürzel tippt, hat sie nicht
 * gelesen. Hört am Dokument, also nach jedem Bauteil, das die Taste selbst braucht. `tasten` stehen klein
 * da („arrowdown“); `tu` sagt, ob es die Taste genommen hat. Die Eingabetaste gehört immer dem, was sie
 * selbst drückt oder aufklappt.
 */
export function useTasten<K extends string>(
  tasten: ReadonlySet<K>,
  flaeche: () => Element | null | undefined,
  tu: (taste: K, ziel: Element) => boolean,
): void {
  const handle = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.repeat || e.isComposing) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    // Mit der Feststelltaste ist es ein „G“; `/` liegt auf der deutschen Tastatur über der 7.
    const taste = e.key.toLowerCase() as K;
    if (!tasten.has(taste)) return;
    const { target } = e;
    const wo = flaeche();
    if (!(target instanceof Element) || !wo?.contains(target)) return;
    if (istEingabefeld(target) || target.closest(EIGENE) || wo.querySelector(FRAGE)) return;
    if (taste === 'enter' && target.closest(GEDRUECKT)) return;
    if (tu(taste, target)) e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => handle(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
}
