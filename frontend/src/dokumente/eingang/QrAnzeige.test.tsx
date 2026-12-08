import { http, HttpResponse } from 'msw';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import QrAnzeige from './QrAnzeige';

const code = (n: number, renew = 1) => ({
  display_id: 3,
  code: `llh_de_code${n}`,
  valid_until: '2026-12-08 14:00:00',
  renew_in_seconds: renew,
});

function eingang(id: number, unit: string) {
  return {
    id,
    origin: 'external' as const,
    filed_by_id: 2,
    filed_by_name: null,
    sender_name: 'Max Polizist',
    sender_unit: unit,
    note: null,
    file_name: `IMG_${id}.jpg`,
    mime: 'image/jpeg',
    size: 10,
    received_at: '2026-12-08 13:32:00',
    status: 'open' as const,
    resolved_at: null,
    resolved_by_name: null,
    document_id: null,
  };
}

describe('QR-Anzeige', () => {
  it('zeigt Code, Einsatz und Restzeit, holt den nächsten Code und meldet das Ende', async () => {
    const aufrufe: string[] = [];
    server.use(
      http.post('/api/incidents/1/document-inbox/displays', () => {
        aufrufe.push('oeffnen');
        return HttpResponse.json(code(1, 1), { status: 201 });
      }),
      http.post('/api/incidents/1/document-inbox/displays/3/codes', () => {
        aufrufe.push('erneuern');
        return aufrufe.filter((a) => a === 'erneuern').length === 1
          ? HttpResponse.json(code(2, 1), { status: 201 })
          : HttpResponse.json({ error: 'Anzeige beendet' }, { status: 409 });
      }),
    );
    renderMitProviders(
      <QrAnzeige
        einsatzId={1}
        einsatzName="ÜBUNG – Starkregen Musterstadt"
        eingaenge={[]}
        onSchliessen={() => {}}
      />,
    );
    expect(await screen.findByTitle('QR-Code für Externe')).toBeTruthy();
    expect(screen.getByText('ÜBUNG – Starkregen Musterstadt')).toBeTruthy();
    expect(screen.getByText(/neuer Code in/)).toBeTruthy();
    expect(await screen.findByText('Anzeige beendet', {}, { timeout: 6000 })).toBeTruthy();
    expect(aufrufe).toEqual(['oeffnen', 'erneuern', 'erneuern']);
    expect(screen.getByRole('button', { name: 'Neu öffnen' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sperren' })).toBeNull();
  });

  it('listet nur Externe, die nach dem Öffnen kamen', async () => {
    server.use(
      http.post('/api/incidents/1/document-inbox/displays', () =>
        HttpResponse.json(code(1, 600), { status: 201 }),
      ),
    );
    const { rerender } = renderMitProviders(
      <QrAnzeige
        einsatzId={1}
        einsatzName="X"
        eingaenge={[eingang(4, 'Bauhof')]}
        onSchliessen={() => {}}
      />,
    );
    await screen.findByText('Eingegangen (0)');
    rerender(
      <QrAnzeige
        einsatzId={1}
        einsatzName="X"
        eingaenge={[eingang(4, 'Bauhof'), eingang(5, 'PI Musterstadt')]}
        onSchliessen={() => {}}
      />,
    );
    expect(await screen.findByText('Eingegangen (1)')).toBeTruthy();
    expect(screen.getByText('PI Musterstadt')).toBeTruthy();
    expect(screen.queryByText('Bauhof')).toBeNull();
  });

  it('„Sperren“ sperrt die Anzeige und schließt', async () => {
    const gesperrt = vi.fn();
    const zu = vi.fn();
    server.use(
      http.post('/api/incidents/1/document-inbox/displays', () =>
        HttpResponse.json(code(1, 600), { status: 201 }),
      ),
      http.post('/api/incidents/1/document-inbox/displays/3/lock', () => {
        gesperrt();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderMitProviders(
      <QrAnzeige einsatzId={1} einsatzName="X" eingaenge={[]} onSchliessen={zu} />,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Sperren' }));
    await waitFor(() => expect(zu).toHaveBeenCalled());
    expect(gesperrt).toHaveBeenCalledTimes(1);
  });
});
