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

describe('<Legende> fest (LLH-2562)', () => {
  it('ohne onSchalte eine Liste ohne Knöpfe', () => {
    render(<Legende folge={FOLGE} wort={(k) => `Phase ${k}`} farbe={() => 'red'} />);
    const liste = screen.getByRole('list', { name: 'Legende' });
    expect(liste).toHaveTextContent('Phase a');
    expect(liste).toHaveTextContent('Phase b');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('eine offene Spanne ist gestrichelt und ungefüllt, Füllung und Kante getrennt', () => {
    const { container } = render(
      <Legende
        folge={FOLGE}
        wort={(k) => k}
        farbe={(k) =>
          k === 'a'
            ? { fuellung: 'rgb(0, 0, 255)', kante: 'rgb(255, 0, 0)' }
            : { fuellung: 'transparent', kante: 'rgb(255, 0, 0)', gestrichelt: true }
        }
      />,
    );
    const [a, b] = container.querySelectorAll<HTMLElement>('[data-lfh="legende-kaestchen"]');
    expect(a.style.backgroundColor).toBe('rgb(0, 0, 255)');
    expect(a.style.border).toBe('1px solid rgb(255, 0, 0)');
    expect(b.style.backgroundColor).toBe('transparent');
    expect(b.style.border).toBe('1px dashed rgb(255, 0, 0)');
  });

  it('ein Kästchen für alle Legenden: 12 × 10', () => {
    const { container } = render(<Legende folge={FOLGE} wort={(k) => k} farbe={() => 'red'} />);
    const k = container.querySelector<HTMLElement>('[data-lfh="legende-kaestchen"]')!;
    expect(k.style.width).toBe('12px');
    expect(k.style.height).toBe('10px');
  });
});

describe('<Legende> schaltbar: Kästchen', () => {
  it('ausgeblendet heißt leeres Kästchen mit Rand', () => {
    const { container } = render(<Probe />);
    fireEvent.click(screen.getByRole('button', { name: 'Reihe a' }));
    const k = container.querySelector<HTMLElement>('[data-lfh="legende-kaestchen"]')!;
    expect(k.style.backgroundColor).toBe('transparent');
    expect(k.style.border).toBe('1px solid red');
  });
});
