import { fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { expect, it, vi } from 'vitest';
import { useTasten } from './useTasten';

const TASTEN = new Set(['enter', 'arrowdown'] as const);

function Flaeche({ tu }: { tu: (taste: string) => boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useTasten(TASTEN, () => ref.current, tu);
  return (
    <div ref={ref} tabIndex={-1} data-testid="flaeche">
      <button type="button">Taste</button>
      <a href="#ziel">Verweis</a>
      <details>
        <summary>Mehr</summary>
      </details>
    </div>
  );
}

it('die Eingabetaste gehört dem, was sie selbst drückt oder aufklappt', () => {
  const tu = vi.fn(() => true);
  render(<Flaeche tu={tu} />);
  for (const text of ['Taste', 'Verweis', 'Mehr'])
    // `true`: Niemand hat sie dem Browser weggenommen.
    expect(fireEvent.keyDown(screen.getByText(text), { key: 'Enter' }), text).toBe(true);
  expect(tu).not.toHaveBeenCalled();

  expect(fireEvent.keyDown(screen.getByTestId('flaeche'), { key: 'Enter' })).toBe(false);
  fireEvent.keyDown(screen.getByText('Taste'), { key: 'ArrowDown' });
  expect(tu.mock.calls.map(([taste]: unknown[]) => taste)).toEqual(['enter', 'arrowdown']);
});
