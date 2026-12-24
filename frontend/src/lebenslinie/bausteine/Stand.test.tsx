import { beforeAll, describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Stand } from './Stand';

beforeAll(() => applyLebenslinieCss('Stand'));

const DURCHSICHTIG = 'rgba(0, 0, 0, 0)';
const ROT = 'rgb(168, 22, 15)';

function stil(element: React.ReactElement, wort: string) {
  const { unmount } = render(<LebenslinieWurzel>{element}</LebenslinieWurzel>);
  const s = getComputedStyle(screen.getByText(wort));
  const werte = {
    grund: s.backgroundColor,
    rahmen: `${s.borderTopStyle} ${s.borderTopColor}`,
  };
  unmount();
  return werte;
}

describe('Stand', () => {
  test('handeln mit inArbeit ist umrandet, das Wort bleibt', () => {
    expect(stil(<Stand art="handeln">Ablösung fällig</Stand>, 'Ablösung fällig')).toEqual({
      grund: ROT,
      rahmen: `solid ${ROT}`,
    });
    expect(
      stil(
        <Stand art="handeln" inArbeit>
          Ablösung fällig
        </Stand>,
        'Ablösung fällig',
      ),
    ).toEqual({ grund: DURCHSICHTIG, rahmen: `solid ${ROT}` });
  });

  test('beachten und ruhig sind Schrift, keine Fläche', () => {
    for (const art of ['beachten', 'ruhig'] as const) {
      expect(stil(<Stand art={art}>bald fällig</Stand>, 'bald fällig')).toMatchObject({
        grund: DURCHSICHTIG,
        rahmen: expect.stringMatching(/^none/),
      });
    }
  });

  test('Fehlendes ist gestrichelt und farblos', () => {
    const { grund, rahmen } = stil(<Stand art="fehlt">Führung fehlt</Stand>, 'Führung fehlt');
    expect(grund).toBe(DURCHSICHTIG);
    expect(rahmen).toBe('dashed rgb(105, 114, 123)');
  });

  test('handeln und beachten tragen neben dem Wort ein eigenes Zeichen, das nicht vorgelesen wird', () => {
    const { container } = render(
      <>
        <Stand art="handeln">überfällig</Stand>
        <Stand art="beachten">bald fällig</Stand>
        <Stand art="ruhig">im Einsatz</Stand>
      </>,
    );
    const zeichen = [...container.querySelectorAll('svg')];
    expect(zeichen).toHaveLength(2);
    expect(zeichen[0].innerHTML).not.toBe(zeichen[1].innerHTML);
    for (const z of zeichen) expect(z).toHaveAttribute('aria-hidden', 'true');
    expect(container).toHaveTextContent('überfälligbald fälligim Einsatz');
  });
});
