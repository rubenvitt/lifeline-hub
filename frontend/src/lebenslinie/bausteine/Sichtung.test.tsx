import { render } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Sichtung } from './Sichtung';

beforeAll(() => applyLebenslinieCss('Sichtung'));

const marke = (kategorie: string | null, isKurz = false) => {
  const { container } = render(
    <LebenslinieWurzel>
      <Sichtung kategorie={kategorie} isKurz={isKurz} />
    </LebenslinieWurzel>,
  );
  return container.querySelector<HTMLElement>('.ll-sichtung')!;
};

describe('Sichtung', () => {
  it.each([
    ['sk1', 'SK I akut'],
    ['sk2', 'SK II schwer'],
    ['sk3', 'SK III leicht'],
    ['sk4', 'SK IV abwartend'],
    ['tot', 'tot'],
    ['unverletzt', 'unverletzt'],
    [null, 'nicht gesichtet'],
    // Ein neuerer Server kennt mehr: gesichtet ist sie trotzdem.
    ['sk5', 'sk5'],
  ])('%s heißt „%s“, auch kurz', (kategorie, text) => {
    expect(marke(kategorie)).toHaveTextContent(new RegExp(`^${text}$`));
    expect(marke(kategorie, true)).toHaveTextContent(new RegExp(`^${text}$`));
  });

  it('gibt nur einer bekannten Kategorie eine Farbe', () => {
    expect(marke('sk1').dataset.sk).toBe('sk1');
    expect(marke('sk5').dataset.sk).toBe('unbekannt');
    expect(marke(null).dataset.sk).toBe('ohne');
  });
});
