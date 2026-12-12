import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderMitProviders } from '../../test/utils';
import FachebenenAbschnitt from './FachebenenAbschnitt';
import { defaultFachebenenSichtbar } from './fachebenenAuswahl';
import { FACHEBENEN } from './fachebenen';

/** Fachebenen ohne Einsatz-Props (LLH-2574): der Abschnitt trägt sich auf `/karte` allein. */
function zeige(einsatz?: { einsatzId: number }) {
  const onFachebeneToggle = vi.fn();
  renderMitProviders(
    <FachebenenAbschnitt
      fachebenenSichtbar={defaultFachebenenSichtbar()}
      onFachebeneToggle={onFachebeneToggle}
      fachebenenStatus={{}}
      suche=""
      istOffen={() => true}
      umschalten={() => () => {}}
      drohne={
        einsatz ? { darfSchalten: false, onLivebild: vi.fn(), onZugeschaltet: vi.fn() } : undefined
      }
      {...einsatz}
    />,
  );
  return { onFachebeneToggle };
}

describe('FachebenenAbschnitt (LLH-2574)', () => {
  it('schaltet eine Fachebene ohne Einsatz-Props', async () => {
    const { onFachebeneToggle } = zeige();
    await userEvent.click(screen.getByRole('switch', { name: FACHEBENEN.pegelonline.label }));
    expect(onFachebeneToggle).toHaveBeenCalledWith('pegelonline', true);
  });

  it('bietet ohne Einsatz keine Drohnenlage an', () => {
    zeige();
    expect(screen.queryByRole('switch', { name: FACHEBENEN.drohne.label })).not.toBeInTheDocument();
  });
});
