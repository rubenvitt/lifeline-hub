import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useReihe } from './useReihe';

function Reihe({ namen, aktuell = 0 }: { namen: readonly string[]; aktuell?: number }) {
  const { reihe, glied } = useReihe(aktuell, namen.length);
  return (
    <div {...reihe}>
      {namen.map((name, i) => (
        <button key={name} type="button" {...glied(i)}>
          {name}
        </button>
      ))}
    </div>
  );
}
const halte = () =>
  screen
    .getAllByRole('button')
    .filter((b) => b.tabIndex === 0)
    .map((b) => b.textContent);

describe('useReihe', () => {
  it('schrumpft die Reihe unter dem Fokus, bleibt ein Halt für Tab', () => {
    const { rerender } = render(<Reihe namen={['A', 'B', 'C']} />);
    act(() => screen.getByRole('button', { name: 'C' }).focus());
    expect(halte()).toEqual(['C']);
    // C ist anderswo erledigt worden.
    rerender(<Reihe namen={['A', 'B']} />);
    expect(halte()).toEqual(['B']);
  });

  it('auch der aktuelle Eintrag liegt nie hinter dem Ende', () => {
    render(<Reihe namen={['A', 'B']} aktuell={5} />);
    expect(halte()).toEqual(['B']);
  });
});
