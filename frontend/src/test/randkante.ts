import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CSSProperties } from 'react';

/** Was `theme/sprache.css` im neuen Rahmen an `<html>` setzt, je Variable. */
export const NEUER_RAHMEN: Record<string, string> = Object.fromEntries(
  [
    .../:root\[data-lfh-rahmen='neu'\] \{([^}]*)\}/
      .exec(readFileSync(resolve('src/theme/sprache.css'), 'utf8'))![1]!
      .matchAll(/(--lfh-[\w-]+):\s*([^;]+);/g),
  ].map(([, name, wert]) => [name!, wert!]),
);

/**
 * Löst die Variablen aus `theme/randkante.ts` in einem Stilwert auf, wie der Browser es täte:
 * ohne Angabe wie im bisherigen Rahmen (jede Variable fällt auf ihren Rückfall), mit
 * {@link NEUER_RAHMEN} auf die Werte des neuen. Andere Variablen bleiben stehen.
 */
export function loeseKantenAuf(wert: string, neu: Record<string, string> = {}): string {
  const start = wert.search(/var\(--lfh-[\w-]+,/);
  if (start < 0) return wert;
  let tiefe = 0;
  let ende = start + 3;
  for (; ende < wert.length; ende++) {
    if (wert[ende] === '(') tiefe++;
    if (wert[ende] === ')' && --tiefe === 0) break;
  }
  const innen = wert.slice(start + 4, ende);
  const komma = innen.indexOf(',');
  const name = innen.slice(0, komma).trim();
  const ersatz = neu[name] ?? innen.slice(komma + 1).trim();
  return loeseKantenAuf(wert.slice(0, start) + ersatz + wert.slice(ende + 1), neu);
}

/** Gesetzter Stil eines Elements, aufgelöst wie im bisherigen Rahmen. */
export const stilBisher = (el: HTMLElement, eigenschaft: keyof CSSStyleDeclaration): string =>
  loeseKantenAuf(String(el.style[eigenschaft]));

/** Gesetzter Stil eines Elements, aufgelöst wie im neuen Rahmen. */
export const stilNeu = (el: HTMLElement, eigenschaft: keyof CSSStyleDeclaration): string =>
  loeseKantenAuf(String(el.style[eigenschaft]), NEUER_RAHMEN);

/** Ein Stilobjekt, jeder Wert aufgelöst wie im bisherigen Rahmen oder mit den Werten `neu`. */
export const loeseStilAuf = (
  stil: CSSProperties,
  neu: Record<string, string> = {},
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(stil).map(([name, wert]) => [
      name,
      typeof wert === 'string' ? loeseKantenAuf(wert, neu) : wert,
    ]),
  );
