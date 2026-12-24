import { http, HttpResponse } from 'msw';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { adapterListeFixture, POSTFACH_ART, postfachAdapterFixture } from '../../test/adapterDaten';
import type { AdapterAnzeige, PostfachMailTest } from '../../api/types';
import AdapterAnsicht from './AdapterAnsicht';

vi.mock('../../auth/AuthContext', () => ({
  useAuth: vi.fn(),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));

import { useAuth } from '../../auth/AuthContext';
import { adminFixture, authWertFixture } from '../../test/fixtures';

/** Anbindung „Postfach (IMAP)“ in der Ansicht (LLH-1195): Profil, Abgewiesene, Beispielmail. */

const ERKANNT: PostfachMailTest = {
  sender: 'alarm@leitstelle.example',
  sender_allowed: true,
  subject: 'ÜBUNG – Starkregen Musterstadt',
  profile: 'freitext',
  alarm: {
    kind: 'neu',
    is_test: false,
    einsatznummer: '2026-000123',
    stichwort: 'TH Wasser',
    meldung: 'Keller unter Wasser',
    ort: { strasse: 'Hauptstraße', hausnummer: '12', plz: '12345', gemeinde: 'Musterstadt' },
  },
};

function stelleBereit(adapter: AdapterAnzeige, antwort: PostfachMailTest = ERKANNT) {
  const gesendet: unknown[] = [];
  server.use(
    http.get('/api/admin/adapter', () =>
      HttpResponse.json(adapterListeFixture({ adapter: [adapter], arten: [POSTFACH_ART] })),
    ),
    http.get('/api/admin/adapter/a1/attempts', () => HttpResponse.json([])),
    http.post('/api/admin/adapter/a1/mail-test', async ({ request }) => {
      gesendet.push(await request.json());
      return HttpResponse.json(antwort);
    }),
  );
  return gesendet;
}

function rendere() {
  return renderMitProviders(
    <Routes>
      <Route
        path="/admin/einstellungen/anbindungen/adapter/:adapterId"
        element={<AdapterAnsicht />}
      />
    </Routes>,
    { route: '/admin/einstellungen/anbindungen/adapter/a1', datenRouter: true },
  );
}

const paneel = (titel: string) =>
  screen.getByRole('heading', { name: titel }).closest<HTMLElement>('section')!;

describe('Postfach in der Adapter-Ansicht', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });

  it('zeigt das Profil als Wort und die Bezeichnungen nur beim Freitext', async () => {
    stelleBereit(postfachAdapterFixture('a1'));
    rendere();
    await screen.findByRole('heading', { name: 'Beispielmail' });
    const einstellungen = paneel('Einstellungen');
    expect(within(einstellungen).getByText('Freitext')).toBeInTheDocument();
    expect(within(einstellungen).getByText('Bezeichnung Stichwort')).toBeInTheDocument();
  });

  it('blendet die Bezeichnungen bei einem Anhangprofil aus', async () => {
    stelleBereit(
      postfachAdapterFixture('a1', {
        einstellungen: { host: 'imap.example.org', profil: 'fireboard' } as never,
      }),
    );
    rendere();
    await screen.findByRole('heading', { name: 'Beispielmail' });
    const einstellungen = paneel('Einstellungen');
    expect(within(einstellungen).getByText('Anhang Fireboard (XML/JSON)')).toBeInTheDocument();
    expect(within(einstellungen).queryByText('Bezeichnung Stichwort')).not.toBeInTheDocument();
  });

  it('nennt die abgewiesenen Mails im Zustand', async () => {
    stelleBereit(
      postfachAdapterFixture('a1', {
        abgewiesen: { count: 3, last_at: '2026-12-24 08:00:00', last_sender: 'x@fremd.example' },
      }),
    );
    rendere();
    await screen.findByRole('heading', { name: 'Beispielmail' });
    const abgewiesen = paneel('Zustand').querySelector<HTMLElement>(
      '[data-lfh="postfach-abgewiesen"]',
    )!;
    expect(within(abgewiesen).getByText('3')).toBeInTheDocument();
    expect(within(abgewiesen).getByText('x@fremd.example')).toBeInTheDocument();
  });

  it('prüft eingefügten Quelltext und zeigt, was erkannt wurde', async () => {
    const gesendet = stelleBereit(postfachAdapterFixture('a1'));
    const user = userEvent.setup();
    rendere();
    const feld = await screen.findByRole('textbox', { name: 'Quelltext der Mail' });
    await user.click(feld);
    await user.paste('From: alarm@leitstelle.example\n\nStichwort: TH Wasser');
    await user.click(screen.getByRole('button', { name: 'Prüfen' }));
    const ergebnis = await screen.findByRole('status');
    expect(gesendet).toEqual([{ text: 'From: alarm@leitstelle.example\n\nStichwort: TH Wasser' }]);
    expect(within(ergebnis).getByText('freigegeben')).toBeInTheDocument();
    expect(within(ergebnis).getByText('TH Wasser')).toBeInTheDocument();
    expect(within(ergebnis).getByText('Hauptstraße 12, 12345 Musterstadt')).toBeInTheDocument();
  });

  it('schickt eine Datei als Base64 und nennt einen nicht freigegebenen Absender', async () => {
    const gesendet = stelleBereit(postfachAdapterFixture('a1'), {
      ...ERKANNT,
      sender: 'x@fremd.example',
      sender_allowed: false,
      alarm: undefined,
    });
    const user = userEvent.setup();
    rendere();
    await screen.findByRole('heading', { name: 'Beispielmail' });
    const eingabe = document.querySelector<HTMLInputElement>(
      '[data-lfh="postfach-beispielmail-datei"]',
    )!;
    await user.upload(eingabe, new File(['From: x@fremd.example\n\nä'], 'depesche.eml'));
    const ergebnis = await screen.findByRole('status');
    expect(gesendet).toHaveLength(1);
    const { base64 } = gesendet[0] as { base64: string };
    expect(new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)))).toBe(
      'From: x@fremd.example\n\nä',
    );
    expect(within(ergebnis).getByText('nicht freigegeben')).toBeInTheDocument();
    expect(within(ergebnis).getByText('nichts erkannt')).toBeInTheDocument();
  });
});
