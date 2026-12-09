import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import Legende from './Legende';
import { schalteReihe } from './legendeKern';

const FOLGE = ['a', 'b'] as const;

function Probe() {
  const [aus, setAus] = useState<ReadonlySet<'a' | 'b'>>(new Set());
  return (
    <Legende
      folge={FOLGE}
      wort={(k) => `Reihe ${k}`}
      farbe={() => 'red'}
      aus={aus}
      onSchalte={(k) => setAus(schalteReihe(FOLGE, aus, k))}
    />
  );
}

describe('<Legende>', () => {
  it('jeder Eintrag ist ein Schalter, gedrückt heißt sichtbar', () => {
    render(<Probe />);
    expect(screen.getByRole('button', { name: 'Reihe a' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Klick blendet aus, der Zustand steht nicht nur in der Farbe', () => {
    render(<Probe />);
    const a = screen.getByRole('button', { name: 'Reihe a' });
    fireEvent.click(a);
    expect(a).toHaveAttribute('aria-pressed', 'false');
    expect(a).toHaveStyle({ textDecoration: 'line-through' });
    fireEvent.click(a);
    expect(a).toHaveAttribute('aria-pressed', 'true');
  });

  it('die letzte sichtbare Reihe bleibt an', () => {
    render(<Probe />);
    fireEvent.click(screen.getByRole('button', { name: 'Reihe a' }));
    const b = screen.getByRole('button', { name: 'Reihe b' });
    expect(b).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(b);
    expect(b).toHaveAttribute('aria-pressed', 'true');
  });
});
