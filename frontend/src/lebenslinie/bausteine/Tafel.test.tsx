import { beforeAll, describe, expect, test } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Tafel } from './Tafel';

beforeAll(() => applyLebenslinieCss('Tafel'));

describe('Tafel', () => {
  test('jede Spalte trägt Kopf, Summe, Lage und ihre Blöcke; nur die Fläche rollt', () => {
    render(
      <LebenslinieWurzel>
        <Tafel
          spalten={[
            {
              key: 'nord',
              titel: 'Nord',
              summe: '1/1/6//8',
              lage: 'angespannt',
              leer: false,
              id: 'abschnitt-3',
            },
            { key: 'sued', titel: 'Süd', summe: 'keine', leer: true },
          ]}
          block={(key) => <p>Block {key}</p>}
        />
      </LebenslinieWurzel>,
    );
    const nord = screen.getByRole('region', { name: 'Nord' });
    expect(within(nord).getByRole('heading', { name: 'Nord' })).toBeVisible();
    expect(nord).toHaveAttribute('id', 'abschnitt-3');
    expect(nord).toHaveTextContent('Nord1/1/6//8angespanntBlock nord');
    // Eine leere Spalte bleibt Ziel: Auch ihr Block wird gezeichnet.
    const sued = screen.getByRole('region', { name: 'Süd' });
    expect(within(sued).getByText('Block sued')).toBeVisible();
    expect(getComputedStyle(nord).flexGrow).toBe('1');
    expect(getComputedStyle(sued).flexGrow).toBe('0');
    expect(getComputedStyle(nord.parentElement!).overflowX).toBe('auto');
  });
});
