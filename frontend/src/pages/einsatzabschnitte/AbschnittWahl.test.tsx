import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import type { Einsatzabschnitt } from '../../api/types';
import { optionenVon, waehle } from '../../test/auswahlListe';
import AbschnittWahl from './AbschnittWahl';

/**
 * Auswahl eines Abschnitts mit Anlegen an Ort und Stelle (LLH-2410, `frontend/AGENTS.md`, „Eine
 * Verknüpfung steht an beiden Enden“, Punkt 4): ein getippter Name, den es nicht gibt, wird mit
 * „… als Abschnitt anlegen“ angelegt und danach gewählt.
 */

const FELD = 'Abschnitt';
const abschnitte = {
  data: [
    { id: 3, name: 'EA Nord' },
    { id: 4, name: 'EA Süd' },
  ] as unknown as Einsatzabschnitt[],
  isError: false,
  error: null,
};

function renderWahl({ darfAnlegen = true }: { darfAnlegen?: boolean } = {}) {
  const onChange = vi.fn();
  renderMitProviders(
    <AbschnittWahl
      aria-label={FELD}
      einsatzId={1}
      abschnitte={abschnitte}
      darfAnlegen={darfAnlegen}
      value={null}
      onChange={onChange}
    />,
  );
  return onChange;
}

describe('AbschnittWahl', () => {
  it('wählt einen vorhandenen Abschnitt', async () => {
    const onChange = renderWahl();
    await waehle(FELD, 'EA Süd');
    expect(onChange).toHaveBeenCalledWith(4);
  });

  it('legt einen unbekannten Namen als Abschnitt an und wählt ihn', async () => {
    let body: unknown;
    server.use(
      http.post('/api/incidents/1/sectors', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ id: 9, name: 'EA West' }, { status: 201 });
      }),
    );
    const onChange = renderWahl();
    await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'EA West');
    await waehle(FELD, '„EA West“ als Abschnitt anlegen');
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(9));
    expect(body).toEqual({ name: 'EA West' });
  });

  it('ein vorhandener Name bietet nichts an', async () => {
    renderWahl();
    await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'ea nord');
    expect(optionenVon(FELD).some((o) => o.includes('anlegen'))).toBe(false);
  });

  it('ohne Recht zum Anlegen kein Eintrag', async () => {
    renderWahl({ darfAnlegen: false });
    await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'EA West');
    expect(optionenVon(FELD).some((o) => o.includes('anlegen'))).toBe(false);
  });

  it('eine Ablehnung steht als „Abschnitt nicht angelegt“ unter der Auswahl', async () => {
    server.use(
      http.post('/api/incidents/1/sectors', () =>
        HttpResponse.json({ error: 'Name schon vergeben' }, { status: 409 }),
      ),
    );
    const onChange = renderWahl();
    await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'EA West');
    await waehle(FELD, '„EA West“ als Abschnitt anlegen');
    expect(await screen.findByText('Abschnitt nicht angelegt')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
