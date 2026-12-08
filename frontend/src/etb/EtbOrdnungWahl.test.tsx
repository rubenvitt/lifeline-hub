import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderMitProviders } from '../test/utils';
import EtbOrdnungWahl from './EtbOrdnungWahl';
import { etbOrdnungVergessenFuerTests, leseEtbOrdnung } from './ordnungStore';

/** Umschalter der Ordnung (LLH-2289): eine Segmentleiste, die den Gerätespeicher liest und setzt. */
describe('EtbOrdnungWahl', () => {
  beforeEach(() => {
    localStorage.clear();
    etbOrdnungVergessenFuerTests();
  });
  afterEach(() => {
    localStorage.clear();
    etbOrdnungVergessenFuerTests();
  });

  it('zeigt „Nr.“ und „Zeit“ in einer Gruppe „Ordnung der Zeitachse“, vorgewählt ist Nr.', () => {
    renderMitProviders(<EtbOrdnungWahl />);
    const gruppe = screen.getByRole('radiogroup', { name: 'Ordnung der Zeitachse' });
    expect(gruppe).toBeInTheDocument();
    const nr = screen.getByRole('radio', { name: /nach laufender Nummer/ });
    const zeit = screen.getByRole('radio', { name: /nach Ereigniszeit/ });
    expect(nr).toHaveTextContent('Nr.');
    expect(zeit).toHaveTextContent('Zeit');
    expect(nr).toBeChecked();
    expect(zeit).not.toBeChecked();
  });

  it('ein Klick auf „Zeit“ setzt die Ordnung dieses Geräts', async () => {
    renderMitProviders(<EtbOrdnungWahl />);
    await userEvent.click(screen.getByRole('radio', { name: /nach Ereigniszeit/ }));
    expect(leseEtbOrdnung()).toBe('zeit');
    expect(screen.getByRole('radio', { name: /nach Ereigniszeit/ })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: /nach laufender Nummer/ }));
    expect(leseEtbOrdnung()).toBe('nr');
  });

  it('liest eine gespeicherte Wahl', () => {
    localStorage.setItem('lifeline.etb.ordnung', 'zeit');
    renderMitProviders(<EtbOrdnungWahl />);
    expect(screen.getByRole('radio', { name: /nach Ereigniszeit/ })).toBeChecked();
  });
});
