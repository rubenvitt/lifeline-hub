import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { focusManager } from '@tanstack/react-query';
import { server } from '../test/server';
import { neuerQueryClient, renderMitProviders } from '../test/utils';
import { globalKeys } from '../api/queryKeys';
import PasskeyHinzufuegenDialog from './PasskeyHinzufuegenDialog';

const { startRegistrationMock, startAuthenticationMock } = vi.hoisted(() => ({
  startRegistrationMock: vi.fn(),
  startAuthenticationMock: vi.fn(),
}));
vi.mock('@simplewebauthn/browser', () => ({
  startRegistration: startRegistrationMock,
  startAuthentication: startAuthenticationMock,
}));

const challenge = {
  publicKey: {
    rp: { name: 'lifeline-hub', id: 'localhost' },
    user: { id: 'dXNlci1oYW5kbGU', name: 'admin', displayName: 'Admin' },
    challenge: 'Y2hhbGxlbmdl',
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  },
};
const credErgebnis = {
  id: 'Y3JlZC1pZA',
  rawId: 'Y3JlZC1pZA',
  response: { attestationObject: 'YXR0ZXN0', clientDataJSON: 'Y2xpZW50RGF0YQ' },
  type: 'public-key',
  clientExtensionResults: {},
};

function stand(methods: string[], { bestaetigt = false, codeRequired = false } = {}) {
  server.use(
    http.get('/api/auth/confirm', () =>
      HttpResponse.json({
        confirmed_until: bestaetigt ? '2999-01-01 00:00:00' : null,
        methods,
        code_required: codeRequired,
      }),
    ),
  );
}

function zeige(props: Partial<React.ComponentProps<typeof PasskeyHinzufuegenDialog>> = {}) {
  const onSchliessen = vi.fn();
  renderMitProviders(<PasskeyHinzufuegenDialog offen onSchliessen={onSchliessen} {...props} />);
  return { onSchliessen };
}

beforeEach(() => {
  startRegistrationMock.mockReset();
  startAuthenticationMock.mockReset();
});

describe('PasskeyHinzufuegenDialog (LLH-2174)', () => {
  it('fragt bei Passwortweg nach dem Passwort und sendet es zur Bestätigung', async () => {
    stand(['password']);
    let body: unknown = null;
    server.use(
      http.post('/api/auth/confirm', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();

    const dialog = await screen.findByRole('dialog');
    await userEvent.type(await within(dialog).findByLabelText('Aktuelles Passwort'), 'geheim123');
    expect(within(dialog).queryByLabelText('Code aus der Authenticator-App')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));

    // Danach der zweite Schritt.
    expect(await within(dialog).findByRole('button', { name: 'Passkey anlegen' })).toBeEnabled();
    expect(body).toEqual({ password: 'geheim123' });
  });

  it('verlangt bei aktivem zweiten Faktor den Code und schickt ihn mit', async () => {
    stand(['password'], { codeRequired: true });
    let body: unknown = null;
    server.use(
      http.post('/api/auth/confirm', async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    zeige();

    const dialog = await screen.findByRole('dialog');
    await userEvent.type(await within(dialog).findByLabelText('Aktuelles Passwort'), 'geheim123');
    await userEvent.type(within(dialog).getByLabelText('Code aus der Authenticator-App'), '123456');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));

    await within(dialog).findByRole('button', { name: 'Passkey anlegen' });
    expect(body).toEqual({ password: 'geheim123', code: '123456' });
  });

  it('lässt bei falschem Passwort im ersten Schritt stehen und zeigt die Ablehnung', async () => {
    stand(['password']);
    server.use(
      http.post('/api/auth/confirm', () =>
        HttpResponse.json({ error: 'Passwort falsch' }, { status: 422 }),
      ),
    );
    zeige();

    const dialog = await screen.findByRole('dialog');
    await userEvent.type(await within(dialog).findByLabelText('Aktuelles Passwort'), 'falsch');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));

    expect(await within(dialog).findByText('Passwort falsch')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Passkey anlegen' })).toBeNull();
  });

  it('bietet bei vorhandenem Passkey „Mit vorhandenem Passkey bestätigen“ und kein Passwortfeld', async () => {
    stand(['passkey']);
    const reihenfolge: string[] = [];
    server.use(
      http.post('/api/auth/confirm/passkey/start', () => {
        reihenfolge.push('start');
        return HttpResponse.json(challenge);
      }),
      http.post('/api/auth/confirm/passkey/finish', () => {
        reihenfolge.push('finish');
        return new HttpResponse(null, { status: 204 });
      }),
    );
    startAuthenticationMock.mockImplementation(async () => {
      reihenfolge.push('get');
      return credErgebnis;
    });
    zeige();

    const dialog = await screen.findByRole('dialog');
    const knopf = await within(dialog).findByRole('button', {
      name: 'Mit vorhandenem Passkey bestätigen',
    });
    expect(within(dialog).queryByLabelText('Aktuelles Passwort')).toBeNull();
    // Ohne Passwortweg gibt es nichts, was „Bestätigen“ absenden könnte: kein toter Knopf (LFH-370).
    expect(within(dialog).queryByRole('button', { name: 'Bestätigen' })).toBeNull();
    await userEvent.click(knopf);

    expect(await within(dialog).findByRole('button', { name: 'Passkey anlegen' })).toBeEnabled();
    expect(reihenfolge).toEqual(['start', 'get', 'finish']);
  });

  it('leitet beim SSO-Weg zur Bestätigung bei der Organisation und kommt auf /profil?passkey=neu zurück', async () => {
    stand(['sso']);
    const assignSpion = vi.fn();
    const ursprung = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...ursprung, assign: assignSpion },
    });
    try {
      zeige();
      const dialog = await screen.findByRole('dialog');
      await userEvent.click(
        await within(dialog).findByRole('button', { name: 'Bei der Organisation neu anmelden' }),
      );
      expect(assignSpion).toHaveBeenCalledWith(
        '/api/auth/oidc/confirm?von=%2Fprofil%3Fpasskey%3Dneu',
      );
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: ursprung });
    }
  });

  it('beginnt bei gültigem Bestätigungsfenster gleich mit dem zweiten Schritt', async () => {
    stand(['password'], { bestaetigt: true });
    zeige();

    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('button', { name: 'Passkey anlegen' })).toBeEnabled();
    expect(within(dialog).queryByLabelText('Aktuelles Passwort')).toBeNull();
  });

  it('springt auf den ersten Schritt zurück, wenn register/start „bestaetigung_noetig“ meldet', async () => {
    stand(['password'], { bestaetigt: true });
    server.use(
      http.post('/api/auth/webauthn/register/start', () =>
        HttpResponse.json(
          { error: 'Bestätigung nötig', grund: 'bestaetigung_noetig' },
          { status: 422 },
        ),
      ),
    );
    zeige();

    const dialog = await screen.findByRole('dialog');
    // Das Fenster läuft zwischen Öffnen und Anlegen ab: der Stand wird danach frisch gelesen.
    const bezeichnung = await within(dialog).findByLabelText('Bezeichnung');
    await userEvent.clear(bezeichnung);
    await userEvent.type(bezeichnung, 'Büro-Laptop');
    stand(['password']);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Passkey anlegen' }));

    expect(await within(dialog).findByLabelText('Aktuelles Passwort')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Die Bestätigung ist abgelaufen. Erneut bestätigen.'),
    ).toBeInTheDocument();
    expect(startRegistrationMock).not.toHaveBeenCalled();

    // Nach der erneuten Bestätigung steht die eigene Bezeichnung wieder da, nicht die Vorgabe:
    // ändern lässt sie sich später nicht mehr.
    server.use(http.post('/api/auth/confirm', () => new HttpResponse(null, { status: 204 })));
    await userEvent.type(within(dialog).getByLabelText('Aktuelles Passwort'), 'geheim123');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    expect(await within(dialog).findByLabelText('Bezeichnung')).toHaveValue('Büro-Laptop');
  });

  it('behält die eigene Bezeichnung auch nach der Bestätigung mit vorhandenem Passkey', async () => {
    stand(['passkey'], { bestaetigt: true });
    server.use(
      http.post('/api/auth/webauthn/register/start', () =>
        HttpResponse.json(
          { error: 'Bestätigung nötig', grund: 'bestaetigung_noetig' },
          { status: 422 },
        ),
      ),
      http.post('/api/auth/confirm/passkey/start', () => HttpResponse.json(challenge)),
      http.post('/api/auth/confirm/passkey/finish', () => new HttpResponse(null, { status: 204 })),
    );
    startAuthenticationMock.mockResolvedValue(credErgebnis);
    zeige();

    const dialog = await screen.findByRole('dialog');
    const bezeichnung = await within(dialog).findByLabelText('Bezeichnung');
    await userEvent.clear(bezeichnung);
    await userEvent.type(bezeichnung, 'Diensthandy');
    stand(['passkey']);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Passkey anlegen' }));
    await userEvent.click(
      await within(dialog).findByRole('button', { name: 'Mit vorhandenem Passkey bestätigen' }),
    );

    expect(await within(dialog).findByLabelText('Bezeichnung')).toHaveValue('Diensthandy');
  });

  it('fragt nach „code_noetig“ den Stand neu ab und zeigt danach das Code-Feld', async () => {
    stand(['password']);
    let body: unknown = null;
    server.use(
      http.post('/api/auth/confirm', async ({ request }) => {
        body = await request.json();
        // Der zweite Faktor wurde nach dem Öffnen eingerichtet: der Stand kannte ihn noch nicht.
        stand(['password'], { codeRequired: true });
        return HttpResponse.json(
          { error: 'Code aus der Authenticator-App fehlt', grund: 'code_noetig' },
          { status: 422 },
        );
      }),
    );
    zeige();

    const dialog = await screen.findByRole('dialog');
    await userEvent.type(await within(dialog).findByLabelText('Aktuelles Passwort'), 'geheim123');
    expect(within(dialog).queryByLabelText('Code aus der Authenticator-App')).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));

    await waitFor(() => expect(body).toEqual({ password: 'geheim123' }));
    expect(
      await within(dialog).findByLabelText('Code aus der Authenticator-App'),
    ).toBeInTheDocument();
    // Das Passwort bleibt stehen; nur der Code fehlt noch.
    expect(within(dialog).getByLabelText('Aktuelles Passwort')).toHaveValue('geheim123');
  });

  it('zeigt den Fehler des zuletzt gestarteten Wegs, nicht den des anderen', async () => {
    stand(['password', 'passkey']);
    server.use(
      http.post('/api/auth/confirm', () =>
        HttpResponse.json({ error: 'Passwort falsch' }, { status: 422 }),
      ),
      http.post('/api/auth/confirm/passkey/start', () =>
        HttpResponse.json({ error: 'Zu viele Versuche. Später erneut.' }, { status: 422 }),
      ),
    );
    zeige();

    const dialog = await screen.findByRole('dialog');
    await userEvent.type(await within(dialog).findByLabelText('Aktuelles Passwort'), 'falsch');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    expect(await within(dialog).findByText('Passwort falsch')).toBeInTheDocument();

    await userEvent.click(
      within(dialog).getByRole('button', { name: 'Mit vorhandenem Passkey bestätigen' }),
    );
    expect(
      await within(dialog).findByText('Zu viele Versuche. Später erneut.'),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText('Passwort falsch')).toBeNull();
  });

  it('hält den ermittelten Schritt, wenn der Stand im Hintergrund neu geladen wird', async () => {
    stand(['password']);
    let abrufe = 0;
    let freigeben: () => void = () => undefined;
    server.use(
      http.get('/api/auth/confirm', async () => {
        abrufe += 1;
        // Ab dem zweiten Abruf hängt die Antwort, bis der Test sie freigibt.
        if (abrufe > 1) await new Promise<void>((r) => (freigeben = r));
        return HttpResponse.json({
          confirmed_until: null,
          methods: ['password'],
          code_required: false,
        });
      }),
    );
    const client = neuerQueryClient();
    renderMitProviders(<PasskeyHinzufuegenDialog offen onSchliessen={vi.fn()} />, { client });

    const dialog = await screen.findByRole('dialog');
    const feld = await within(dialog).findByLabelText('Aktuelles Passwort');
    await userEvent.type(feld, 'geheim');

    // Rückkehr aus der Authenticator-App: ein Fokuswechsel lädt den Stand nicht neu.
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await new Promise((r) => setTimeout(r, 50));
    expect(abrufe).toBe(1);
    focusManager.setFocused(undefined);

    // Auch ein Neuladen aus anderem Grund blendet die Felder nicht aus.
    void client.invalidateQueries({ queryKey: globalKeys.bestaetigung() });
    await waitFor(() => expect(abrufe).toBe(2));
    expect(within(dialog).getByLabelText('Aktuelles Passwort')).toHaveValue('geheim');
    freigeben();
  });

  it('zeigt im vorgegebenen ersten Schritt ohne Stand den Ladefehler mit „Erneut laden“ statt der Warnung', async () => {
    server.use(
      http.get('/api/auth/confirm', () => HttpResponse.json({ error: 'kaputt' }, { status: 500 })),
    );
    zeige({
      startSchritt: 'bestaetigen',
      startFehler: 'Die Bestätigung über die Organisation ist fehlgeschlagen.',
    });

    const dialog = await screen.findByRole('dialog');
    const neu = await within(dialog).findByRole('button', { name: 'Erneut laden' });
    expect(within(dialog).queryByText(/keinen Weg zur Bestätigung/)).toBeNull();

    stand(['sso']);
    await userEvent.click(neu);
    expect(
      await within(dialog).findByRole('button', { name: 'Bei der Organisation neu anmelden' }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/keinen Weg zur Bestätigung/)).toBeNull();
  });

  it('warnt erst nach geladenem Stand ohne jeden Weg', async () => {
    stand([]);
    zeige({ startSchritt: 'bestaetigen' });

    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText('Für dieses Konto gibt es keinen Weg zur Bestätigung.'),
    ).toBeInTheDocument();
  });

  it('nennt im SSO-Knopf den Anmeldedienst, sonst die Organisation', async () => {
    stand(['sso']);
    zeige({ ssoAnbieter: 'DRK-Login' });

    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByRole('button', { name: 'Bei DRK-Login neu anmelden' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Bei der Organisation neu anmelden' }),
    ).toBeNull();
  });

  it('zeigt den Fehler der Rückkehr vom SSO-Weg im ersten Schritt', async () => {
    stand(['sso']);
    zeige({
      startSchritt: 'bestaetigen',
      startFehler: 'Die Bestätigung über die Organisation ist fehlgeschlagen.',
    });

    const dialog = await screen.findByRole('dialog');
    expect(
      await within(dialog).findByText('Die Bestätigung über die Organisation ist fehlgeschlagen.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: 'Bei der Organisation neu anmelden' }),
      ).toBeInTheDocument(),
    );
  });
});
