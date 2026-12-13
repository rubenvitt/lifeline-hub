import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { sichtbareFormfelder } from '../test/feldbudget';
import { waehle } from '../test/auswahlListe';
import type { ZeichenBegriff } from '../api/types';
import { wortkatalog } from '../zeichen/wortkatalog';
import ZeichenBegriffFormModal from './ZeichenBegriffFormModal';

const rtw = wortkatalog().find((e) => e.id === 'rtw')!.zeichenSpec;

const begriff: ZeichenBegriff = {
  id: 4,
  kuerzel: 'GW-San',
  name: 'Gerätewagen Sanität',
  suchwoerter: ['Sanitätsdienst'],
  beschreibung: 'Fahrzeug · Sanität',
  zeichen_spec: rtw,
};

function dialog() {
  return screen.getByRole('dialog');
}

describe('ZeichenBegriffFormModal (LLH-2579)', () => {
  it('Feldbudget: Kürzel, Name und Zeichen sichtbar, der Rest eingeklappt', async () => {
    renderMitProviders(<ZeichenBegriffFormModal offen begriff={null} onClose={() => {}} />);
    await screen.findByRole('button', { name: 'Anlegen' });
    const felder = sichtbareFormfelder(dialog()).map(
      (f) => f.querySelector('label')?.textContent ?? '',
    );
    expect(felder).toEqual(['Kürzel', 'Name', 'Zeichen']);
    expect(screen.getByText('Weitere Angaben')).toBeInTheDocument();
  });

  it('legt mit Zeichen aus der Katalogvorlage an', async () => {
    let gesendet: unknown = null;
    server.use(
      http.post('/api/symbol-terms', async ({ request }) => {
        gesendet = await request.json();
        return HttpResponse.json({ ...begriff, id: 9 }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderMitProviders(<ZeichenBegriffFormModal offen begriff={null} onClose={() => {}} />);
    await user.type(await screen.findByLabelText('Kürzel'), 'GW-San');
    await user.type(screen.getByLabelText('Name'), 'Gerätewagen Sanität');
    await waehle('Vorlage aus dem Katalog', 'RTW · Rettungswagen');
    await waitFor(() =>
      expect(document.querySelector('[data-lfh="zeichen-begriff-vorschau"] svg')).not.toBeNull(),
    );
    await user.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(gesendet).toEqual({
        kuerzel: 'GW-San',
        name: 'Gerätewagen Sanität',
        suchwoerter: [],
        beschreibung: null,
        zeichen_spec: rtw,
      }),
    );
  });

  it('ohne Zeichen kein Anlegen', async () => {
    let gesendet = false;
    server.use(
      http.post('/api/symbol-terms', () => {
        gesendet = true;
        return HttpResponse.json(begriff, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderMitProviders(<ZeichenBegriffFormModal offen begriff={null} onClose={() => {}} />);
    await user.type(await screen.findByLabelText('Kürzel'), 'X');
    await user.type(screen.getByLabelText('Name'), 'Y');
    await user.click(screen.getByRole('button', { name: 'Anlegen' }));
    expect(await screen.findByText('Zeichen wählen')).toBeInTheDocument();
    expect(gesendet).toBe(false);
  });

  it('Bearbeiten ersetzt den ganzen Begriff, auch die eingeklappten Felder', async () => {
    let gesendet: unknown = null;
    server.use(
      http.put('/api/symbol-terms/4', async ({ request }) => {
        gesendet = await request.json();
        return HttpResponse.json(begriff);
      }),
    );
    const user = userEvent.setup();
    renderMitProviders(<ZeichenBegriffFormModal offen begriff={begriff} onClose={() => {}} />);
    const name = await screen.findByLabelText('Name');
    await waitFor(() => expect(name).toHaveValue('Gerätewagen Sanität'));
    await user.clear(name);
    await user.type(name, 'GW Sanitätsdienst');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(gesendet).toEqual({
        kuerzel: 'GW-San',
        name: 'GW Sanitätsdienst',
        suchwoerter: ['Sanitätsdienst'],
        beschreibung: 'Fahrzeug · Sanität',
        zeichen_spec: rtw,
      }),
    );
  });

  it('legt mit Vorlage aus einem gesetzten Zeichen an (LLH-2593); Abbrechen fragt nicht nach', async () => {
    let gesendet: unknown = null;
    server.use(
      http.post('/api/symbol-terms', async ({ request }) => {
        gesendet = await request.json();
        return HttpResponse.json({ ...begriff, id: 9 }, { status: 201 });
      }),
    );
    const gespeichert: ZeichenBegriff[] = [];
    const user = userEvent.setup();
    renderMitProviders(
      <ZeichenBegriffFormModal
        offen
        begriff={null}
        vorlage={{ zeichen_spec: rtw, kuerzel: 'GW-San', beschreibung: 'Fahrzeug · Sanität' }}
        onClose={() => {}}
        onGespeichert={(b) => gespeichert.push(b)}
      />,
    );
    await waitFor(() => expect(screen.getByLabelText('Kürzel')).toHaveValue('GW-San'));
    expect(document.querySelector('[data-lfh="zeichen-begriff-vorschau"] svg')).not.toBeNull();
    await user.type(screen.getByLabelText('Name'), 'Gerätewagen Sanität');
    await user.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(gesendet).toEqual({
        kuerzel: 'GW-San',
        name: 'Gerätewagen Sanität',
        suchwoerter: [],
        beschreibung: 'Fahrzeug · Sanität',
        zeichen_spec: rtw,
      }),
    );
    await waitFor(() => expect(gespeichert.map((b) => b.id)).toEqual([9]));
  });
});
