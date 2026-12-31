import { useEffect, useEffectEvent } from 'react';
import { istEingabefeld } from '../../alarm/useEingangshinweis';

/** G gelesen, L in die Lage, A Auftrag, E erledigt. */
export type SchrittKuerzel = 'g' | 'l' | 'a' | 'e';
/** Dazu `/`: ins Suchfeld. */
type Kuerzel = SchrittKuerzel | '/';
const KUERZEL: ReadonlySet<string> = new Set<Kuerzel>(['g', 'l', 'a', 'e', '/']);

/** Hier gilt jede Taste dem Bauteil selbst, oder eine Rückfrage wartet auf ihre Antwort. */
const EIGENE = '[role="menu"], [role="dialog"], [role="listbox"], dialog';
const FRAGE = '.ll-rueckfrage-frage:not(.ll-rueckfrage-fehler)';

/**
 * Tastenkürzel, solange der Fokus in `flaeche` steht. Nie in Feldern, Menüs und Fenstern, nie mit Strg,
 * Alt oder Meta, und nicht, solange dort eine Rückfrage offen ist: Wer Kürzel tippt, hat sie nicht
 * gelesen. Hört am Dokument, also nach jedem Bauteil, das die Taste selbst braucht.
 */
export function useKuerzel(
  flaeche: () => Element | null | undefined,
  tu: (kuerzel: Kuerzel, ziel: Element) => boolean,
): void {
  const handle = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.repeat || e.isComposing) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    // Mit der Feststelltaste ist es ein „G“; `/` liegt auf der deutschen Tastatur über der 7.
    const taste = e.key.toLowerCase();
    if (!KUERZEL.has(taste)) return;
    const { target } = e;
    const wo = flaeche();
    if (!(target instanceof Element) || !wo?.contains(target)) return;
    if (istEingabefeld(target) || target.closest(EIGENE) || wo.querySelector(FRAGE)) return;
    if (tu(taste as Kuerzel, target)) e.preventDefault();
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => handle(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);
}
