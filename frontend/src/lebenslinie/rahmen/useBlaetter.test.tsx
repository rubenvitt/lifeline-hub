import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { BlattArt } from './Blatt';
import { useBlaetter } from './useBlaetter';

function start(art: BlattArt) {
  function Rahmen() {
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
});
