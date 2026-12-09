import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import ZielWahl, { type ZielFrage } from './ZielWahl';

function frage(onWahl = vi.fn()): ZielFrage {
  return {
    titel: 'Tim Exempel in Einheit …',
    gruppen: [
      {
        titel: 'Abschnitt Nord',
        optionen: [
          { key: 'e:20', label: '1. Zug', tiefe: 0, gesperrt: null },
          { key: 'f:30', label: '1. Zug · 19-1', tiefe: 1, gesperrt: 'Fahrzeuge nur lesen' },
        ],
      },
      {
        titel: 'Ohne Abschnitt',
        optionen: [{ key: 'e:21', label: 'Betreuungsgruppe', tiefe: 0, gesperrt: null }],
      },
    ],
    onWahl,
  };
}

describe('ZielWahl (LLH-2541)', () => {
  it('gruppiert nach Abschnitt; die Wahl schließt und meldet das Ziel', async () => {
    const onWahl = vi.fn();
    const onSchliessen = vi.fn();
    renderMitProviders(<ZielWahl frage={frage(onWahl)} onSchliessen={onSchliessen} />);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Abschnitt Nord' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Betreuungsgruppe' }));
    expect(onSchliessen).toHaveBeenCalled();
    expect(onWahl).toHaveBeenCalledWith('e:21');
  });

  it('Gesperrtes steht mit Grund da und ist nicht wählbar', async () => {
    renderMitProviders(<ZielWahl frage={frage()} onSchliessen={vi.fn()} />);
    const knopf = (await screen.findByRole('dialog')).querySelectorAll<HTMLElement>(
      '[data-lfh="ziel-option"]',
    )[1];
    expect(knopf).toBeDisabled();
    expect(knopf).toHaveAccessibleDescription('· Fahrzeuge nur lesen');
  });

  it('die Suche filtert und sagt „Kein Treffer“', async () => {
    renderMitProviders(<ZielWahl frage={frage()} onSchliessen={vi.fn()} />);
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Suchen' }), 'betreu');
    expect(within(dialog).getAllByRole('button', { name: /Betreuungsgruppe/ })).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: '1. Zug' })).toBeNull();
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Suchen' }), 'xyz');
    expect(within(dialog).getByText('Kein Treffer')).toBeInTheDocument();
  });
});
