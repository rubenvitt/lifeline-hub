import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../test/utils';
import BesatzungUebernehmenDialog from './BesatzungUebernehmenDialog';

/**
 * LLH-2441: „Instance created by `useForm` is not connected to any Form element". Der Dialog
 * hängt geschlossen in der Fahrzeugliste und im Besatzungsblock der Einheit; sein Effekt, der
 * weggefallene Kräfte aus der Wahl nimmt, las die Wahl schon beim Einhängen, ohne dass ein
 * `<Form>` stand.
 *
 * **Eigene Datei, und das ist Absicht:** `@rc-component/util` gibt dieselbe Warnung je
 * Modulinstanz nur EINMAL aus (`warningOnce`); Vitest isoliert die Module je Testdatei.
 */

afterEach(() => vi.restoreAllMocks());

/** Die Prüfung von rc-field-form läuft in einem `setTimeout(…, 0)` nach dem Aufruf. */
const naechsterMakrotask = () => new Promise((r) => setTimeout(r, 0));

describe('BesatzungUebernehmenDialog · Formularbindung (LLH-2441)', () => {
  it('fasst geschlossen seine Formularinstanz nicht an', async () => {
    const spy = vi.spyOn(console, 'error');
    renderMitProviders(
      <BesatzungUebernehmenDialog
        einsatzId={7}
        auftrag={null}
        personal={[]}
        fuehrerId={null}
        onSchliessen={() => {}}
      />,
    );

    await act(naechsterMakrotask);

    expect(
      spy.mock.calls.filter((c: unknown[]) => String(c[0]).includes('is not connected')),
    ).toEqual([]);
  });
});
