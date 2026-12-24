/**
 * Wohin eine Taste den Fokus in einer Reihe trägt, am Ende geht es vorn weiter; `undefined` für jede
 * andere Taste. `quer`: Auch links und rechts bewegen, für Reihen, die nebeneinander stehen.
 */
export function focusTarget(
  taste: string,
  von: number,
  anzahl: number,
  { quer = false } = {},
): number | undefined {
  if (taste === 'ArrowDown' || (quer && taste === 'ArrowRight')) return (von + 1) % anzahl;
  if (taste === 'ArrowUp' || (quer && taste === 'ArrowLeft')) return (von - 1 + anzahl) % anzahl;
  if (taste === 'Home') return 0;
  if (taste === 'End') return anzahl - 1;
  return undefined;
}
