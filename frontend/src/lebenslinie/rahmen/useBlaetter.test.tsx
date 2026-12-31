import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { BlattArt } from './Blatt';
import {
  goOhneDruck,
  usePlatzAdresse,
  weiterleitungStand,
  type PlatzAdresse,
} from '../../routing/platzAdresse';
import { useBlaetter } from './useBlaetter';

let platz: PlatzAdresse;

function start(art: BlattArt) {
  function Rahmen() {
    platz = usePlatzAdresse('/kraefte');
    const rahmen = useRef<HTMLDivElement>(null);
    const { blatt, toggle } = useBlaetter(rahmen);
    return (
      <div ref={rahmen}>
        <button data-ll-oeffnet="" onClick={(e) => toggle(art, e.currentTarget)}>
          Öffnen
        </button>
        <p>Seite</p>
        <output>{blatt?.art ?? 'zu'}</output>
      </div>
    );
  }
  const router = createMemoryRouter([{ path: '*', element: <Rahmen /> }], {
    initialEntries: ['/kraefte', '/kraefte?einheit=1'],
    initialIndex: 1,
  });
  render(<RouterProvider router={router} />);
  return router;
}
const stand = () => screen.getByRole('status').textContent;
const open = () => userEvent.click(screen.getByRole('button', { name: 'Öffnen' }));

describe('Blätter des Rahmens', () => {
  it.each([
    ['module', 'zu'],
    ['alarme', 'alarme'],
  ] as const)('ein Klick auf die Seite: „%s“ ist danach %s', async (art, danach) => {
    start(art);
    await open();
    expect(stand()).toBe(art);
    await userEvent.click(screen.getByText('Seite'));
    expect(stand()).toBe(danach);
  });

  it.each(['module', 'alarme'] as const)(
    '„%s“ schließt bei Zurück und beim Wechsel des Orts, nicht bei einem Filter',
    async (art) => {
      const router = start(art);
      await open();
      await act(() => router.navigate('/kraefte?einheit=1&frage=offen', { replace: true }));
      expect(stand()).toBe(art);
      await act(() => router.navigate(-1));
      expect(stand()).toBe('zu');
      await open();
      await act(() => router.navigate('/etb'));
      expect(stand()).toBe('zu');
    },
  );

  it.each(['module', 'alarme'] as const)(
    '„%s“ bleibt, wenn eine Antwort die Akte dahinter wechselt oder schließt; Zurück schließt es',
    async (art) => {
      const router = start(art);
      await open();
      await act(async () => void goOhneDruck(() => platz.open('/kraefte/5')));
      expect(router.state.location.pathname).toBe('/kraefte/5');
      expect(stand()).toBe(art);
      await act(async () => void goOhneDruck(() => platz.close()));
      expect(router.state.location.pathname).toBe('/kraefte');
      expect(stand()).toBe(art);
      await act(() => router.navigate(-1));
      expect(stand()).toBe('zu');
    },
  );

  it.each(['module', 'einsatz'] as const)(
    '„%s“ bleibt bei einer Weiterleitung, die nach dem Öffnen kommt; ein Wechsel danach schließt es (LLH-2712)',
    async (art) => {
      const router = start(art);
      await open();
      const von = router.state.location.key;
      await act(() => router.navigate('/etb', { replace: true, state: weiterleitungStand(von) }));
      expect(router.state.location.pathname).toBe('/etb');
      expect(stand()).toBe(art);
      // Nur der Schritt vom Eintrag, den sie ersetzt: eine Marke von woanders zählt nicht.
      await act(() => router.navigate('/lage', { replace: true, state: weiterleitungStand(von) }));
      expect(stand()).toBe('zu');
      await open();
      await act(() => router.navigate('/kraefte'));
      expect(stand()).toBe('zu');
    },
  );
});
