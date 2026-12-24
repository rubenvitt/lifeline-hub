import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactNode } from 'react';
import { quellwurzel } from './ratsche';

/**
 * Legt `grund.css` (mit den Schriften aus `rollen.css`) und das CSS der genannten Bausteine der
 * Lebenslinie ins Dokument, damit ein Test das berechnete Aussehen prüft statt Klassennamen.
 * Gelesen über `node:fs`, Vitest liefert CSS leer (`css: false`). Einmal je Testdatei in
 * `beforeAll` rufen; jede Datei hat ihr eigenes Dokument.
 */
export function applyLebenslinieCss(...bausteine: string[]): void {
  const src = quellwurzel('CSS der Lebenslinie');
  const style = document.createElement('style');
  style.textContent = [
    'theme/rollen.css',
    'lebenslinie/grund.css',
    ...bausteine.map((b) => `lebenslinie/bausteine/${b}.css`),
  ]
    .map((datei) => readFileSync(join(src, datei), 'utf8'))
    .join('\n');
  document.head.append(style);
}

/** Die Wurzel, ohne die es weder Farbe noch Maß gibt. */
export function LebenslinieWurzel({
  hand = 'maus',
  children,
}: {
  hand?: 'maus' | 'hand' | 'handschuh';
  children: ReactNode;
}) {
  return (
    <div className="ll" data-licht="tag" data-hand={hand}>
      {children}
    </div>
  );
}
