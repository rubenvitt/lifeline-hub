import { expect, test } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useTafelSeiten } from './useTafelSeiten';

function Probe() {
  const { tafel, open } = useTafelSeiten();
  return (
    <>
      <div ref={tafel}>
        <div>
          <section className="ll-tafel-spalte" aria-label="Nord" />
        </div>
      </div>
      <button type="button" onClick={() => open(0)}>
        weiter
      </button>
    </>
  );
}

test('ein Fensterwechsel nimmt der angesprungenen Spalte den Fokus nicht, erst das Verlassen', () => {
  render(<Probe />);
  fireEvent.click(screen.getByRole('button'));
  const spalte = screen.getByRole('region', { name: 'Nord' });
  expect(spalte).toHaveFocus();

  // Geht der Fokus in ein anderes Fenster, bleibt die Spalte `activeElement`.
  fireEvent.blur(spalte);
  expect(spalte).toHaveAttribute('tabindex', '-1');
  expect(spalte).toHaveFocus();

  act(() => screen.getByRole('button').focus());
  expect(spalte).not.toHaveAttribute('tabindex');
});
