import { useSyncExternalStore } from 'react';
import { createBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';

/**
 * Entwürfe, die dieser Tab gesendet, angenommen oder verworfen hat. Bis die Antwort da ist, liegen sie
 * noch im Gerätespeicher; jede Fläche, die Entwürfe zeigt (Schreibzeile, Reiter des ETB), fragt hier nach
 * und zeigt und ändert sie nicht. Sonst stünde derselbe Eintrag zweimal im Tagebuch.
 *
 * Auf Modulebene, denn das Senden läuft weiter, wenn Seite, Einsatz oder Rahmen wechseln. Nach einem
 * Neuladen ist es leer: Der Entwurf steht wieder da, und der Server erkennt ihn an seiner id.
 */
let unterwegs: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function change(neu: ReadonlySet<string>): void {
  unterwegs = neu;
  for (const listener of listeners) listener();
}

export const isUnterwegs = (id: string): boolean => unterwegs.has(id);

export const beginUnterwegs = (id: string): void => change(new Set(unterwegs).add(id));

/** Nicht angenommen: Der Entwurf ist wieder offen. */
export const retractUnterwegs = (id: string): void => {
  if (isUnterwegs(id)) change(new Set([...unterwegs].filter((andere) => andere !== id)));
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useUnterwegs = (): ReadonlySet<string> =>
  useSyncExternalStore(subscribe, () => unterwegs);

/**
 * Einer für alle Flächen, auf Modulebene: Nach dem Absenden steht dort, wo eben die Taste war, schon der
 * nächste Entwurf, oft mit einer neuen Taste. Der zweite Druck eines Doppeldrucks trüge ihn halb fertig
 * ein. Wer inzwischen getippt hat, meint den nächsten Druck (`freigeben`).
 */
export const sendeRiegel = createBestaetigungsRiegel();

/** Vor jedem Test (`src/test/setup.ts`) und für ein nachgestelltes Neuladen. */
export const resetUnterwegsFuerTests = (): void => {
  change(new Set());
  sendeRiegel.freigeben();
};
