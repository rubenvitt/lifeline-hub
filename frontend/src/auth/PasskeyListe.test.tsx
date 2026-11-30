import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import { globalKeys } from '../api/queryKeys';
import { entferneEigenenPasskey, ladeEigenePasskeys } from '../api/passkeys';
import type { PasskeyAnzeige } from '../api/types';
import PasskeyListe from './PasskeyListe';

const PASSKEYS: PasskeyAnzeige[] = [
  { id: 1, label: 'Büro-Laptop', created_at: '2026-10-09 08:00:00', last_used_at: null },
  { id: 2, label: null, created_at: '2026-10-10 08:00:00', last_used_at: '2026-11-01 09:30:00' },
];

function liste(extra: Partial<React.ComponentProps<typeof PasskeyListe>> = {}) {
  const client = neuerQueryClient();
  renderMitProviders(
    <PasskeyListe
      queryKey={globalKeys.passkeysEigene()}
      laden={ladeEigenePasskeys}
      entferne={entferneEigenenPasskey}
      {...extra}
    />,
    { client },
  );
  return client;
}

describe('PasskeyListe (LLH-2174)', () => {
  it('zeigt Bezeichnung, „angelegt am“ und „noch nie benutzt“ bzw. „zuletzt benutzt“', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json(PASSKEYS)));
    liste();

    const zeilen = await waitFor(() => {
      const z = document.querySelectorAll<HTMLElement>('[data-lfh="passkey"]');
      expect(z).toHaveLength(2);
      return Array.from(z);
    });
    expect(within(zeilen[0]).getByText('Büro-Laptop')).toBeInTheDocument();
    expect(within(zeilen[0]).getByText(/angelegt am/)).toBeInTheDocument();
    expect(within(zeilen[0]).getByText(/noch nie benutzt/)).toBeInTheDocument();
    expect(within(zeilen[1]).getByText('Ohne Bezeichnung')).toBeInTheDocument();
    expect(within(zeilen[1]).getByText(/zuletzt benutzt/)).toBeInTheDocument();
    expect(within(zeilen[1]).queryByText(/noch nie benutzt/)).toBeNull();
  });

  it('fragt vor dem Entfernen nach, das Häkchen ist gesetzt und geht als end_sessions=true hinaus', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json(PASSKEYS)));
    let anfrage: URL | null = null;
    server.use(
      http.delete('/api/auth/passkeys/:id', ({ request }) => {
        anfrage = new URL(request.url);
        return HttpResponse.json({ passkeys_removed: 1, sessions_ended: 2 });
      }),
    );
    const client = liste();
    const spion = merkeInvalidierungen(client);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Passkey Büro-Laptop entfernen' }),
    );
    const dialog = await screen.findByRole('dialog');
    // Noch nichts gesendet: erst die Rückfrage.
    expect(anfrage).toBeNull();
    expect(
      within(dialog).getByRole('checkbox', { name: 'Auch alle anderen Anmeldungen beenden' }),
    ).toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Entfernen' }));

    await waitFor(() => expect(anfrage).not.toBeNull());
    expect(anfrage!.pathname).toBe('/api/auth/passkeys/1');
    expect(anfrage!.searchParams.get('end_sessions')).toBe('true');
    // Der Text kommt aus der Antwort.
    expect(
      await screen.findByText('1 Passkey entfernt · 2 Anmeldungen beendet'),
    ).toBeInTheDocument();
    // Beendete Anmeldungen gehören auch aus der Sitzungsliste.
    await waitFor(() => expect(spion()).toContainEqual(['sitzungen']));
    expect(spion()).toContainEqual(['passkeys']);
  });

  it('sendet ohne Häkchen end_sessions=false und lässt die Sitzungen unberührt', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json(PASSKEYS)));
    let anfrage: URL | null = null;
    server.use(
      http.delete('/api/auth/passkeys/:id', ({ request }) => {
        anfrage = new URL(request.url);
        return HttpResponse.json({ passkeys_removed: 1, sessions_ended: 0 });
      }),
    );
    const client = liste();
    const spion = merkeInvalidierungen(client);

    await userEvent.click(
      await screen.findByRole('button', { name: 'Passkey Büro-Laptop entfernen' }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(
      within(dialog).getByRole('checkbox', { name: 'Auch alle anderen Anmeldungen beenden' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Entfernen' }));

    await waitFor(() => expect(anfrage).not.toBeNull());
    expect(anfrage!.searchParams.get('end_sessions')).toBe('false');
    // Ohne beendete Anmeldung kein Sitzungsteil.
    expect(await screen.findByText('1 Passkey entfernt')).toBeInTheDocument();
    await waitFor(() => expect(spion()).toContainEqual(['passkeys']));
    expect(spion()).not.toContainEqual(['sitzungen']);
  });

  it('lässt „Abbrechen“ ohne Anfrage zu', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json(PASSKEYS)));
    let gesendet = false;
    server.use(
      http.delete('/api/auth/passkeys/:id', () => {
        gesendet = true;
        return HttpResponse.json({ passkeys_removed: 1, sessions_ended: 0 });
      }),
    );
    liste();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Passkey Büro-Laptop entfernen' }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));

    // Der Dialog schließt (die Abblendung läuft in jsdom nicht aus); nichts geht hinaus.
    await waitFor(() => expect(dialog).toHaveClass('ant-zoom-leave'));
    expect(gesendet).toBe(false);
  });

  it('zeigt „letzter_passkey_unter_pflicht“ im Dialog, ohne zu schließen', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json([PASSKEYS[0]])));
    server.use(
      http.delete('/api/auth/passkeys/:id', () =>
        HttpResponse.json(
          {
            error: 'Der letzte Passkey bleibt. Zuerst einen neuen Passkey anlegen.',
            grund: 'letzter_passkey_unter_pflicht',
          },
          { status: 422 },
        ),
      ),
    );
    liste();

    await userEvent.click(
      await screen.findByRole('button', { name: 'Passkey Büro-Laptop entfernen' }),
    );
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Entfernen' }));

    expect(
      await within(dialog).findByText(
        'Der letzte Passkey bleibt. Zuerst einen neuen Passkey anlegen.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    // Der Passkey steht weiter in der Liste.
    expect(screen.getAllByText('Büro-Laptop').length).toBeGreaterThan(0);
  });

  it('bietet „Alle entfernen“ nur mit entferneAlle und ab zwei Passkeys', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json(PASSKEYS)));
    liste();
    await screen.findByText('Büro-Laptop');
    expect(screen.queryByRole('button', { name: 'Alle entfernen' })).toBeNull();
  });

  it('entfernt alle Passkeys über entferneAlle mit der Wahl des Häkchens', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json(PASSKEYS)));
    let wahl: boolean | null = null;
    liste({
      entferneAlle: async (beenden) => {
        wahl = beenden;
        return { passkeys_removed: 2, sessions_ended: 1 };
      },
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Alle entfernen' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Entfernen' }));

    await waitFor(() => expect(wahl).toBe(true));
    expect(
      await screen.findByText('2 Passkeys entfernt · 1 Anmeldung beendet'),
    ).toBeInTheDocument();
  });

  it('trägt am Häkchen die Aufschrift des Aufrufers', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json(PASSKEYS)));
    liste({ beendenText: 'Auch alle Anmeldungen dieses Kontos beenden' });

    await userEvent.click(
      await screen.findByRole('button', { name: 'Passkey Büro-Laptop entfernen' }),
    );
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByRole('checkbox', { name: 'Auch alle Anmeldungen dieses Kontos beenden' }),
    ).toBeChecked();
  });

  it('zeigt den Leerzustand', async () => {
    server.use(http.get('/api/auth/passkeys', () => HttpResponse.json([])));
    liste();
    expect(await screen.findByText('Noch kein Passkey angelegt')).toBeInTheDocument();
  });
});

/** Hält fest, welche Prefixe invalidiert wurden. */
function merkeInvalidierungen(client: ReturnType<typeof neuerQueryClient>): () => unknown[] {
  const keys: unknown[] = [];
  const original = client.invalidateQueries.bind(client);
  client.invalidateQueries = ((filter?: { queryKey?: unknown }) => {
    keys.push(filter?.queryKey);
    return original(filter as never);
  }) as typeof client.invalidateQueries;
  return () => keys;
}
