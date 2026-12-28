import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Stand } from './Stand';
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

  describe('mit Klappen', () => {
    const untereinander = document.createElement('style');
    // Das entscheidet sonst die Container Query, die jsdom nicht kennt.
    untereinander.textContent = '.ll-tafel-flaeche { flex-direction: column !important; }';
    afterEach(() => untereinander.remove());

    const zeichne = (offen: string[], onUmschalten = vi.fn(), ziel?: { onWahl: () => void }) => {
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
                kurz: { umfang: '3 Einheiten', stand: <Stand art="handeln">2 offen</Stand> },
                ziel,
              },
              { key: 'sued', titel: 'Süd', summe: '0/0/2//2', leer: false },
              { key: 'west', titel: 'West', summe: 'keine', leer: true },
            ]}
            block={(key) => <p>Block {key}</p>}
            klappen={{ offen: new Set(offen), onUmschalten }}
          />
        </LebenslinieWurzel>,
      );
      return onUmschalten;
    };

    test('nebeneinander bleibt alles offen, und der Kopf ist keine Taste', () => {
      zeichne([]);
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByText('Block nord')).toBeVisible();
      expect(screen.queryByText('2 offen')).toBeNull();
    });

    test('untereinander steht zugeklappt der Kopf mit allem, was zu wissen ist', async () => {
      document.head.append(untereinander);
      const onUmschalten = zeichne(['sued']);
      const nord = screen.getByRole('button', { name: 'Nord' });
      expect(nord).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByText('Block nord')).not.toBeVisible();
      expect(screen.getByRole('region', { name: 'Nord' })).toHaveTextContent(
        'Nord1/1/6//83 Einheiten, angespannt2 offen',
      );
      expect(screen.getByRole('button', { name: 'Süd' })).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByText('Block sued')).toBeVisible();
      await userEvent.click(nord);
      expect(onUmschalten).toHaveBeenCalledExactlyOnceWith('nord');
    });

    test('eine leere Spalte ist keine Klappe', () => {
      document.head.append(untereinander);
      zeichne([]);
      expect(screen.queryByRole('button', { name: 'West' })).toBeNull();
      expect(screen.getByRole('heading', { name: 'West' })).toBeVisible();
    });

    test('als Ziel nimmt der Kopf die Einheit an, und ihr Inhalt steht da', async () => {
      document.head.append(untereinander);
      const onWahl = vi.fn();
      const onUmschalten = zeichne([], undefined, { onWahl });
      await userEvent.click(screen.getByRole('button', { name: 'Nord' }));
      expect(onWahl).toHaveBeenCalledTimes(1);
      expect(onUmschalten).not.toHaveBeenCalled();
      expect(screen.getByText('Block nord')).toBeVisible();
    });
  });
});
