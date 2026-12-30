import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { offenesMenue, waehleMenueEintrag } from '../../test/menue';
import { Route, Routes } from 'react-router';
import Anbindungen from './Anbindungen';
import AnbindungAnsicht, { zugangPatch } from './AnbindungAnsicht';
import { einsatzAnzeige, zustandAnzeige } from './anbindungAnzeige';
import { alsZeitpunkt } from '../../anzeige/zeitEingabe';
import { ablehnungText, scopeText } from '../../api/anbindungen';

vi.mock('../../auth/AuthContext', () => ({
  useAuth: vi.fn(),
  AuthProvider: ({ children }: { children?: unknown }) => children,
}));

import { useAuth } from '../../auth/AuthContext';
import { adminFixture, authWertFixture, benutzerFixture } from '../../test/fixtures';

/** Anbindungen: Maschinenzugänge für Fremdsysteme (LLH-1652). */

const zugang = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Adapter ${id}`,
  scopes: ['alarmmeldungen:write'],
  gueltig_bis: null,
  zustand: 'aktiv',
  is_abgelaufen: false,
  fingerabdruck: 'CPV0-CWYP-XP44-QW0W-5GH2-V0ND-M1T0-YADC',
  fingerabdruck_neu: null,
  angelegt_at: '2026-11-12 09:00:00',
  geaendert_at: '2026-11-12 09:00:00',
  widerrufen_at: null,
  widerrufen_von_name: null,
  zuletzt_genutzt_at: null,
  letzte_ablehnung: null,
  einsatz_freigebbar: false,
  am_hub_erlaubt: false,
  ...extra,
});

/**
 * Das Paneel der Einwurf-Zugänge (LLH-1654) lädt auf derselben Seite eine eigene Liste; hier ist
 * sie leer. Seine Tests stehen in `EinwurfZugaenge.test.tsx`.
 */
function einwurfLeer() {
  server.use(
    http.get('/api/admin/intake-credentials', () =>
      HttpResponse.json({ zugaenge: [], gesperrt_grund: null, transport: 'tls' }),
    ),
  );
}

const HUB = 'Diese Instanz meldet sich für die Organisation bei Hub Kreis.';
const HINWEIS =
  'Eine Anbindung, die nur „Meldungen einreichen“ trägt, lässt sich hier weiter anlegen.';

/** Der nächste PATCH mit Basis antwortet 409 (ein anderer hat inzwischen geändert). */
const konflikt = { offen: false };

/** Liste und Ansicht unter ihren Routen; das Anlegen springt in die Ansicht. */
function renderSeiten(route = '/admin/einstellungen/anbindungen') {
  return renderMitProviders(
    <Routes>
      <Route path="/admin/einstellungen/anbindungen" element={<Anbindungen />} />
      <Route path="/admin/einstellungen/anbindungen/:zugangId" element={<AnbindungAnsicht />} />
    </Routes>,
    { route, datenRouter: true },
  );
}

function stelleBereit(zugaenge: unknown[] = [zugang('a')], gesperrt: string | null = null) {
  konflikt.offen = false;
  einwurfLeer();
  const aufrufe: { pfad: string; body: unknown }[] = [];
  // Der Stand des Servers: jede Änderung landet hier, damit ein Neuladen sie wieder liefert.
  let stand = [...zugaenge] as { id: string }[];
  const merke = <Z extends { id: string }>(z: Z): Z => {
    stand = stand.some((x) => x.id === z.id)
      ? stand.map((x) => (x.id === z.id ? z : x))
      : [z, ...stand];
    return z;
  };
  server.use(
    http.get('/api/admin/integrations', () =>
      HttpResponse.json({
        zugaenge: stand,
        gesperrt_grund: gesperrt,
        nur_meldungen_hinweis: gesperrt ? HINWEIS : null,
        instanz_fingerabdruck: 'ABCD',
      }),
    ),
    http.post('/api/admin/integrations', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      aufrufe.push({ pfad: 'anlegen', body });
      return HttpResponse.json(
        {
          zugang: merke(zugang('neu', { name: body.name, zustand: 'wartet', fingerabdruck: null })),
          code: 'K7QM-3XRA-W9EB-T2HD',
          laeuft_ab_at: '2026-11-12 09:15:00',
        },
        { status: 201 },
      );
    }),
    http.post('/api/admin/integrations/a/revoke', () => {
      aufrufe.push({ pfad: 'widerrufen', body: null });
      return HttpResponse.json(
        merke(
          zugang('a', {
            zustand: 'widerrufen',
            fingerabdruck: null,
            widerrufen_at: '2026-11-12 10:00:00',
          }),
        ),
      );
    }),
    http.patch('/api/admin/integrations/a', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      aufrufe.push({ pfad: 'aendern', body });
      if (konflikt.offen && body.basis_geaendert_at !== undefined) {
        konflikt.offen = false;
        return HttpResponse.json({ error: 'Zwischenzeitlich geändert' }, { status: 409 });
      }
      return HttpResponse.json(
        merke(
          zugang('a', {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.scopes !== undefined ? { scopes: body.scopes } : {}),
            geaendert_at: '2026-11-12 11:00:00',
          }),
        ),
      );
    }),
    http.post('/api/admin/integrations/a/code', () => {
      aufrufe.push({ pfad: 'code', body: null });
      return HttpResponse.json(
        { zugang: zugang('a'), code: 'ZZZZ-YYYY-XXXX-WWWW', laeuft_ab_at: '2026-11-12 09:15:00' },
        { status: 201 },
      );
    }),
  );
  return aufrufe;
}

describe('Anbindungen (LLH-1652)', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });

  it('zeigt Rechte in Klartext mit Wire-Wert, Fingerabdruck und letzte Ablehnung', async () => {
    stelleBereit([
      zugang('a', {
        scopes: ['einsaetze:read', 'events:read'],
        letzte_ablehnung: { at: '2026-11-12 10:38:00', grund: 'uhr', abweichung_s: -420 },
      }),
    ]);
    renderSeiten();
    expect(await screen.findByText('Adapter a')).toBeInTheDocument();
    const rechte = document.querySelector('[data-lfh="anbindung-rechte"]')!;
    expect(rechte.textContent).toBe(
      'Einsätze lesen einsaetze:read · Ereignisse abrufen events:read',
    );
    expect(screen.getByText('CPV0-CWYP-XP44-QW0W-5GH2-V0ND-M1T0-YADC')).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="anbindung-ablehnung"]')!.textContent).toMatch(
      /^Letzte Ablehnung: Uhr geht 7 min nach · /,
    );
  });

  it('legt an und zeigt den Code einmal, mit Kommando', async () => {
    const aufrufe = stelleBereit([]);
    const user = userEvent.setup();
    renderSeiten();
    await screen.findByText('Noch keine Anbindung');
    await user.click(screen.getByRole('button', { name: /Anbindung anlegen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anbindung anlegen' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Traccar-Brücke');
    await user.click(within(dialog).getByRole('checkbox', { name: /Rechner nutzen/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen und Code zeigen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        {
          pfad: 'anlegen',
          body: { name: 'Traccar-Brücke', scopes: ['rechner:use'], gueltig_bis: null },
        },
      ]),
    );
    const code = await screen.findByText('K7QM-3XRA-W9EB-T2HD');
    const box = code.closest<HTMLElement>('[data-lfh="anbindung-code"]')!;
    expect(box.textContent).toMatch(/nur jetzt sichtbar/);
    expect(box.textContent).toMatch(/lifeline-hub zugang redeem .* K7QM-3XRA-W9EB-T2HD/);

    // Escape schließt den Code nicht: er ginge verloren, bevor er abgeschrieben ist.
    screen.getByRole('button', { name: 'Fertig' }).focus();
    await user.keyboard('{Escape}');
    expect(screen.getByText('K7QM-3XRA-W9EB-T2HD')).toBeInTheDocument();
    const codeDialog = screen.getByRole('dialog', { name: 'Code für Traccar-Brücke' });
    expect(within(codeDialog).queryByRole('button', { name: /Close|Schließen/ })).toBeNull();

    // „Fertig“ führt in die Ansicht der neuen Anbindung.
    await user.click(screen.getByRole('button', { name: 'Fertig' }));
    expect(await screen.findByRole('heading', { name: /Traccar-Brücke/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Anbindungen' })).toBeInTheDocument();
  });

  it('bietet „Laufende Einsätze auflisten“ als eigenes Recht an (LLH-2564)', async () => {
    const aufrufe = stelleBereit([]);
    const user = userEvent.setup();
    renderSeiten();
    await screen.findByText('Noch keine Anbindung');
    await user.click(screen.getByRole('button', { name: /Anbindung anlegen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anbindung anlegen' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Schichtplanung');
    const recht = within(dialog).getByRole('checkbox', { name: /Laufende Einsätze auflisten/ });
    expect(recht).toBeEnabled();
    await user.click(recht);
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen und Code zeigen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        {
          pfad: 'anlegen',
          body: { name: 'Schichtplanung', scopes: ['einsaetze:list'], gueltig_bis: null },
        },
      ]),
    );
  });

  it('verlangt beim Anlegen mindestens ein Recht', async () => {
    const aufrufe = stelleBereit([]);
    const user = userEvent.setup();
    renderSeiten();
    await screen.findByText('Noch keine Anbindung');
    await user.click(screen.getByRole('button', { name: /Anbindung anlegen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anbindung anlegen' });
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'x');
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen und Code zeigen' }));
    expect(await within(dialog).findByText('Rechte fehlt')).toBeInTheDocument();
    expect(aufrufe).toEqual([]);
  });

  it('widerruft erst nach Rückfrage; neuer Code aus dem Menü', async () => {
    const aufrufe = stelleBereit();
    renderSeiten();
    await screen.findByText('Adapter a');
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu Anbindung Adapter a' }),
      /Neuer Code/,
    );
    expect(await screen.findByText('ZZZZ-YYYY-XXXX-WWWW')).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Fertig' }));
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu Anbindung Adapter a' }),
      /Widerrufen/,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Adapter a widerrufen?' });
    expect(aufrufe).toEqual([{ pfad: 'code', body: null }]);
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Widerrufen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        { pfad: 'code', body: null },
        { pfad: 'widerrufen', body: null },
      ]),
    );
  });

  it('die Liste bearbeitet nicht selbst, der Name führt in die Ansicht', async () => {
    stelleBereit();
    const user = userEvent.setup();
    renderSeiten();
    await screen.findByText('Adapter a');
    await user.click(screen.getByRole('button', { name: 'Aktionen zu Anbindung Adapter a' }));
    expect(await screen.findByRole('menuitem', { name: /Neuer Code/ })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /Bearbeiten/ })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('link', { name: 'Adapter a' }));
    expect(await screen.findByRole('heading', { name: /Adapter a/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zugang bearbeiten' })).toBeInTheDocument();
  });

  it('zeigt den letzten Stand weiter, wenn das Neuladen scheitert', async () => {
    let fehlschlag = false;
    stelleBereit();
    server.use(
      http.get('/api/admin/integrations', () =>
        fehlschlag
          ? HttpResponse.json({ error: 'kaputt' }, { status: 500 })
          : HttpResponse.json({
              zugaenge: [zugang('a')],
              gesperrt_grund: null,
              instanz_fingerabdruck: 'ABCD',
            }),
      ),
    );
    const { client } = renderSeiten();
    await screen.findByText('Adapter a');
    fehlschlag = true;
    await client.refetchQueries();
    expect(await screen.findByText(/Stand nicht aktuell/)).toBeInTheDocument();
    expect(screen.getByText('Adapter a')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Anbindung anlegen/ })).toBeEnabled();
  });

  it('ohne Liste kein Anlegen, dafür „Erneut abrufen“', async () => {
    einwurfLeer();
    server.use(
      http.get('/api/admin/integrations', () =>
        HttpResponse.json({ error: 'kaputt' }, { status: 500 }),
      ),
    );
    renderSeiten();
    expect(await screen.findByText('Anbindungen nicht ladbar')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Erneut abrufen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Anbindung anlegen/ })).toBeDisabled();
  });

  it('lässt ohne System-Admin nur lesen', async () => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(benutzerFixture()));
    stelleBereit();
    renderSeiten();
    await screen.findByText('Adapter a');
    expect(screen.queryByRole('button', { name: /Anbindung anlegen/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Aktionen zu/ })).not.toBeInTheDocument();
  });

  it('nennt am gekoppelten ELW den Hub und legt nur reine Meldungszugänge an', async () => {
    const aufrufe = stelleBereit([], HUB);
    const user = userEvent.setup();
    renderSeiten();
    expect(
      await screen.findByText(/meldet sich für die Organisation bei Hub Kreis/),
    ).toBeInTheDocument();
    expect(screen.getByText(HINWEIS)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Anbindung anlegen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anbindung anlegen' });
    expect(within(dialog).getByRole('checkbox', { name: /Lage lesen/ })).toBeDisabled();
    expect(within(dialog).getByRole('checkbox', { name: /Rechner nutzen/ })).toBeDisabled();
    expect(within(dialog).getByText(/bei Hub Kreis/)).toBeInTheDocument();
    await user.type(within(dialog).getByRole('textbox', { name: 'Name' }), 'Gateway');
    await user.click(within(dialog).getByRole('checkbox', { name: /Meldungen einreichen/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Anlegen und Code zeigen' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        {
          pfad: 'anlegen',
          body: { name: 'Gateway', scopes: ['meldungen:write'], gueltig_bis: null },
        },
      ]),
    );
  });

  it('gibt am gekoppelten ELW „Neuer Code“ nur für reine Meldungszugänge frei', async () => {
    const aufrufe = stelleBereit(
      [
        zugang('a', { scopes: ['meldungen:write'], am_hub_erlaubt: true }),
        zugang('b', { name: 'Monitor', scopes: ['lage:read'] }),
      ],
      HUB,
    );
    renderSeiten();
    await screen.findByText('Adapter a');
    await waehleMenueEintrag(
      screen.getByRole('button', { name: 'Aktionen zu Anbindung Adapter a' }),
      /Neuer Code/,
    );
    expect(await screen.findByText('ZZZZ-YYYY-XXXX-WWWW')).toBeInTheDocument();
    expect(aufrufe).toEqual([{ pfad: 'code', body: null }]);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Fertig' }));
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Aktionen zu Anbindung Monitor' }));
    const menue = await waitFor(() => {
      const m = offenesMenue();
      expect(within(m).getByRole('menuitem', { name: /Widerrufen/ })).toBeInTheDocument();
      return m;
    });
    expect(within(menue).queryByRole('menuitem', { name: /Neuer Code/ })).toBeNull();
  });

  it('zeigt in der Ansicht eines reinen Meldungszugangs am ELW „Neuer Code“ ohne Sperrhinweis', async () => {
    stelleBereit([zugang('a', { scopes: ['meldungen:write'], am_hub_erlaubt: true })], HUB);
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    expect(await screen.findByRole('button', { name: 'Neuer Code' })).toBeEnabled();
    // Der Zugang selbst ist nicht gesperrt; den Hub nennt nur das Webhook-Paneel, denn dessen
    // Schreibwege lehnt der Server am gekoppelten ELW für jeden Zugang ab (LLH-2239).
    expect(
      screen
        .queryAllByText(/bei Hub Kreis/)
        .filter((e) => !e.closest('[data-lfh="webhook-am-hub"]')),
    ).toEqual([]);
    // Beim Bearbeiten bleibt nur „Meldungen einreichen“ wählbar.
    await user.click(screen.getByRole('button', { name: 'Zugang bearbeiten' }));
    expect(screen.getByRole('checkbox', { name: /Lage lesen/ })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: /Meldungen einreichen/ })).toBeEnabled();
  });

  it('sperrt in der Ansicht eines anderen Zugangs am ELW „Neuer Code“ mit Grund', async () => {
    stelleBereit([zugang('a', { scopes: ['meldungen:write', 'lage:read'] })], HUB);
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    expect(await screen.findByRole('button', { name: 'Neuer Code' })).toBeDisabled();
    expect(screen.getAllByText(/bei Hub Kreis/).length).toBeGreaterThan(0);
    // Ein vorhandenes Recht lässt sich abwählen, ein neues nicht wählen.
    await user.click(screen.getByRole('button', { name: 'Zugang bearbeiten' }));
    expect(screen.getByRole('checkbox', { name: /Lage lesen/ })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: /Rechner nutzen/ })).toBeDisabled();
  });
});

describe('Anbindungen · Rechte ohne Weg (LLH-2335)', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });

  it('sperrt beim Anlegen Rechte ohne Weg und nennt den Einwurf-Zugang', async () => {
    stelleBereit([]);
    const user = userEvent.setup();
    renderSeiten();
    await user.click(await screen.findByRole('button', { name: /Anbindung anlegen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anbindung anlegen' });
    // Alarmmeldungen nimmt `POST /api/v1/alarms` an (LLH-1192).
    expect(
      within(dialog).getByRole('checkbox', { name: /Alarmmeldungen einliefern/ }),
    ).toBeEnabled();
    expect(within(dialog).getByRole('checkbox', { name: /Positionen einliefern/ })).toBeDisabled();
    expect(within(dialog).getByRole('checkbox', { name: /Lage lesen/ })).toBeEnabled();
    const hinweis = dialog.querySelector('[data-lfh="anbindung-rechte-ohne-weg"]')!;
    expect(hinweis.textContent).not.toContain('„Alarmmeldungen einliefern“');
    expect(hinweis.textContent).toContain('„Positionen einliefern“');
    expect(hinweis.textContent).toContain('Einwurf-Zugang');
  });

  it('markiert ein vorhandenes Recht ohne Weg in der Liste', async () => {
    stelleBereit([zugang('a', { scopes: ['positionen:write', 'lage:read'] })]);
    renderSeiten();
    await screen.findByText('Adapter a');
    const rechte = document.querySelector('[data-lfh="anbindung-rechte"]')!;
    expect(rechte.textContent).toBe(
      'Positionen einliefern positionen:write (ohne Wirkung) · Lage lesen lage:read',
    );
  });

  it('behält ein vorhandenes Recht ohne Weg in der Ansicht und lässt es abwählen', async () => {
    const aufrufe = stelleBereit([zugang('a', { scopes: ['positionen:write', 'lage:read'] })]);
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    await user.click(await screen.findByRole('button', { name: 'Zugang bearbeiten' }));
    const positionen = screen.getByRole('checkbox', { name: /Positionen einliefern/ });
    expect(positionen).toBeChecked();
    expect(positionen).toBeEnabled();
    // Nur umbenennen: das Recht geht unverändert mit, nichts wird still entfernt.
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Leitstelle');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe.some((a) => a.pfad === 'aendern')).toBe(true));
    const patch = aufrufe.find((a) => a.pfad === 'aendern')!.body as Record<string, unknown>;
    expect(patch.scopes).toBeUndefined();
  });

  it('markiert vorhandene Rechte ohne Weg auch beim Bearbeiten', async () => {
    stelleBereit([zugang('a', { scopes: ['alarmmeldungen:write', 'positionen:write'] })]);
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    await user.click(await screen.findByRole('button', { name: 'Zugang bearbeiten' }));
    const positionen = screen.getByRole('checkbox', { name: /Positionen einliefern/ });
    expect(positionen).toBeEnabled();
    expect(positionen.closest('label')!.textContent).toContain('(ohne Wirkung)');
    const alarm = screen.getByRole('checkbox', { name: /Alarmmeldungen einliefern/ });
    expect(alarm.closest('label')!.textContent).not.toContain('(ohne Wirkung)');
    expect(document.querySelector('[data-lfh="anbindung-rechte-ohne-weg"]')).not.toBeNull();
  });

  it('nennt am ELW beide Sperrgründe', async () => {
    stelleBereit([], HUB);
    const user = userEvent.setup();
    renderSeiten();
    await user.click(await screen.findByRole('button', { name: /Anbindung anlegen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anbindung anlegen' });
    expect(dialog.querySelector('[data-lfh="anbindung-rechte-am-hub"]')).not.toBeNull();
    expect(dialog.querySelector('[data-lfh="anbindung-rechte-ohne-weg"]')).not.toBeNull();
  });

  it('zeigt einen unbekannten Scope ohne Markierung', async () => {
    stelleBereit([zugang('a', { scopes: ['neu:read'] })]);
    renderSeiten();
    await screen.findByText('Adapter a');
    const rechte = document.querySelector('[data-lfh="anbindung-rechte"]')!;
    expect(rechte.textContent).toBe('neu:read neu:read');
  });
});

describe('Anbindung · Recht eines neueren Servers (LLH-2504)', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });

  it('behält ein unbekanntes Recht, wenn ein anderes umgeschaltet wird', async () => {
    const aufrufe = stelleBereit([zugang('a', { scopes: ['neu:read', 'lage:read'] })]);
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    await user.click(await screen.findByRole('button', { name: 'Zugang bearbeiten' }));
    const fremd = screen.getByRole('checkbox', { name: 'neu:read' });
    expect(fremd).toBeChecked();
    expect(fremd).toBeEnabled();
    await user.click(screen.getByRole('checkbox', { name: /Ereignisse abrufen/ }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe.some((a) => a.pfad === 'aendern')).toBe(true));
    const patch = aufrufe.find((a) => a.pfad === 'aendern')!.body as Record<string, unknown>;
    expect(patch.scopes).toEqual(['lage:read', 'events:read', 'neu:read']);
  });

  it('lässt ein unbekanntes Recht bewusst abwählen', async () => {
    const aufrufe = stelleBereit([zugang('a', { scopes: ['neu:read', 'lage:read'] })]);
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    await user.click(await screen.findByRole('button', { name: 'Zugang bearbeiten' }));
    await user.click(screen.getByRole('checkbox', { name: 'neu:read' }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(aufrufe.some((a) => a.pfad === 'aendern')).toBe(true));
    const patch = aufrufe.find((a) => a.pfad === 'aendern')!.body as Record<string, unknown>;
    expect(patch.scopes).toEqual(['lage:read']);
  });

  it('bietet ein unbekanntes Recht beim Anlegen nicht an', async () => {
    stelleBereit([zugang('a', { scopes: ['neu:read'] })]);
    const user = userEvent.setup();
    renderSeiten();
    await user.click(await screen.findByRole('button', { name: /Anbindung anlegen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Anbindung anlegen' });
    expect(within(dialog).queryByRole('checkbox', { name: 'neu:read' })).toBeNull();
  });

  it('Patch: ein unbekanntes Recht bleibt in der Menge, hinter den bekannten', () => {
    const vorher = { name: 'A', scopes: ['neu:read', 'lage:read'], gueltig_bis: null };
    expect(
      zugangPatch(
        vorher as never,
        { ...vorher, scopes: ['neu:read', 'lage:read', 'events:read'] } as never,
      ),
    ).toEqual({ scopes: ['lage:read', 'events:read', 'neu:read'] });
  });
});

describe('Anbindungen · gelesener Einsatz (LLH-1638)', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });

  it('nennt an Anbindungen mit „Lage lesen“ den gelesenen Einsatz, sonst nichts', async () => {
    stelleBereit([
      zugang('a', {
        name: 'FüKW Monitor',
        scopes: ['lage:read'],
        einsatz_freigebbar: true,
        einsatz_id: 7,
        einsatz_bezeichnung: 'Stadtfest',
      }),
      zugang('b', { name: 'Wache', scopes: ['lage:read'], einsatz_freigebbar: true }),
      zugang('c', { name: 'Alarm-Adapter' }),
    ]);
    renderSeiten();
    await screen.findByText('FüKW Monitor');
    const zeilen = Array.from(document.querySelectorAll('[data-lfh="anbindung-einsatz"]')).map(
      (e) => e.textContent,
    );
    expect(zeilen).toEqual(['liest Stadtfest', 'kein Einsatz freigegeben']);
  });

  it('zeigt ihn auch in der Ansicht', async () => {
    stelleBereit([
      zugang('a', {
        scopes: ['lage:read'],
        einsatz_freigebbar: true,
        einsatz_id: 7,
        einsatz_bezeichnung: 'Stadtfest',
      }),
    ]);
    renderSeiten('/admin/einstellungen/anbindungen/a');
    expect(await screen.findByText('liest Stadtfest')).toBeInTheDocument();
  });

  it('Wortlaut: nur wenn der Server die Anbindung freigebbar nennt', () => {
    expect(einsatzAnzeige({ einsatz_freigebbar: true })).toBe('kein Einsatz freigegeben');
    expect(einsatzAnzeige({ einsatz_freigebbar: true, einsatz_bezeichnung: 'Stadtfest' })).toBe(
      'liest Stadtfest',
    );
    expect(einsatzAnzeige({ einsatz_freigebbar: false })).toBeNull();
  });
});

describe('Anbindung · Ansicht (LLH-1652)', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });

  it('bearbeitet im Paneel und sendet nur Geändertes mit dem Stand beim Öffnen', async () => {
    const aufrufe = stelleBereit([zugang('a', { scopes: ['lage:read'] })]);
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    await user.click(await screen.findByRole('button', { name: 'Zugang bearbeiten' }));
    expect(screen.getByRole('checkbox', { name: /Lage lesen/ })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: /Ereignisse abrufen/ }));
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() =>
      expect(aufrufe).toEqual([
        {
          pfad: 'aendern',
          body: {
            scopes: ['lage:read', 'events:read'],
            basis_geaendert_at: '2026-11-12 09:00:00',
          },
        },
      ]),
    );
  });

  it('ohne Änderung kein Aufruf', async () => {
    const aufrufe = stelleBereit();
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    await user.click(await screen.findByRole('button', { name: 'Zugang bearbeiten' }));
    expect(screen.getByRole('button', { name: 'Speichern' })).toBeDisabled();
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Zugang bearbeiten' })).toBeInTheDocument(),
    );
    expect(aufrufe).toEqual([]);
  });

  it('fragt bei 409 „Zwischenzeitlich geändert“; übernehmen sendet ohne Basis', async () => {
    const aufrufe = stelleBereit();
    konflikt.offen = true;
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    await user.click(await screen.findByRole('button', { name: 'Zugang bearbeiten' }));
    const name = screen.getByRole('textbox', { name: 'Name' });
    await user.clear(name);
    await user.type(name, 'Adapter neu');
    await user.click(screen.getByRole('button', { name: 'Speichern' }));
    await user.click(await screen.findByRole('button', { name: 'Meine Änderung übernehmen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe[0].body).toEqual({
      name: 'Adapter neu',
      basis_geaendert_at: '2026-11-12 09:00:00',
    });
    expect(aufrufe[1].body).toEqual({ name: 'Adapter neu' });
  });

  it('widerrufen: kein Bearbeiten, keine Kopfaktionen, Name des Widerrufenden', async () => {
    stelleBereit([
      zugang('a', {
        zustand: 'widerrufen',
        fingerabdruck: null,
        widerrufen_at: '2026-11-12 10:00:00',
        widerrufen_von_name: 'Ruth Admin',
      }),
    ]);
    renderSeiten('/admin/einstellungen/anbindungen/a');
    expect(await screen.findByText(/von Ruth Admin/)).toBeInTheDocument();
    expect(screen.getByText('ohne Schlüssel')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Neuer Code/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Widerrufen/ })).not.toBeInTheDocument();
  });

  it('der Widerruf-Dialog bleibt offen, solange der Widerruf läuft', async () => {
    stelleBereit();
    let loslassen: () => void = () => {};
    const widerrufenerZugang = zugang('a', {
      zustand: 'widerrufen',
      fingerabdruck: null,
      widerrufen_at: '2026-11-12 10:00:00',
    });
    let fertigWiderrufen = false;
    server.use(
      http.get('/api/admin/integrations', () =>
        HttpResponse.json({
          zugaenge: [fertigWiderrufen ? widerrufenerZugang : zugang('a')],
          gesperrt_grund: null,
          instanz_fingerabdruck: 'ABCD',
        }),
      ),
      http.post(
        '/api/admin/integrations/a/revoke',
        () =>
          new Promise<Response>((fertig) => {
            loslassen = () => {
              fertigWiderrufen = true;
              fertig(
                HttpResponse.json(
                  zugang('a', {
                    zustand: 'widerrufen',
                    fingerabdruck: null,
                    widerrufen_at: '2026-11-12 10:00:00',
                  }),
                ),
              );
            };
          }),
      ),
    );
    const user = userEvent.setup();
    renderSeiten('/admin/einstellungen/anbindungen/a');
    await user.click(await screen.findByRole('button', { name: /Widerrufen/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Adapter a widerrufen?' });
    await user.click(within(dialog).getByRole('button', { name: 'Widerrufen' }));
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeDisabled(),
    );
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Adapter a widerrufen?' })).toBeInTheDocument();
    loslassen();
    expect(await screen.findByText('ohne Schlüssel')).toBeInTheDocument();
  });

  it('eine unbekannte Kennung führt zurück zur Liste', async () => {
    stelleBereit();
    renderSeiten('/admin/einstellungen/anbindungen/gibt-es-nicht');
    expect(await screen.findByText('Anbindung nicht gefunden')).toBeInTheDocument();
  });

  it('Patch: Rechte als Menge, Frist leeren', () => {
    const vorher = {
      name: 'A',
      scopes: ['lage:read', 'events:read'] as const,
      gueltig_bis: alsZeitpunkt('2026-12-01 10:00:00') ?? null,
    };
    expect(
      zugangPatch(
        { ...vorher, scopes: [...vorher.scopes] },
        { ...vorher, name: ' A ', scopes: ['events:read', 'lage:read'] },
      ),
    ).toEqual({});
    expect(
      zugangPatch(
        { ...vorher, scopes: [...vorher.scopes] },
        { ...vorher, scopes: ['events:read'], gueltig_bis: null },
      ),
    ).toEqual({ scopes: ['events:read'], gueltig_bis: null });
  });
});

describe('Anbindungen · Wortlaut', () => {
  it('Zustand als Wort', () => {
    expect(zustandAnzeige({ zustand: 'aktiv', is_abgelaufen: false })).toEqual({
      wort: 'aktiv',
      ton: 'normal',
    });
    expect(zustandAnzeige({ zustand: 'aktiv', is_abgelaufen: true }).wort).toBe('abgelaufen');
    expect(zustandAnzeige({ zustand: 'wartet', is_abgelaufen: false }).wort).toBe(
      'wartet auf Schlüssel',
    );
    expect(zustandAnzeige({ zustand: 'widerrufen', is_abgelaufen: true }).wort).toBe('widerrufen');
  });

  it('Ablehnungsgrund mit Richtung der Uhr', () => {
    expect(ablehnungText({ grund: 'uhr', abweichung_s: -420 })).toBe('Uhr geht 7 min nach');
    expect(ablehnungText({ grund: 'uhr', abweichung_s: 610 })).toBe('Uhr geht 10 min vor');
    expect(ablehnungText({ grund: 'uhr', abweichung_s: 20 })).toBe('Token lebt länger als 60 s');
    expect(ablehnungText({ grund: 'body', abweichung_s: null })).toBe(
      'Body passt nicht zur Signatur (bh)',
    );
  });

  it('unbekannter Scope bleibt als Wire-Wert stehen', () => {
    expect(scopeText('lage:read')).toBe('Lage lesen');
    expect(scopeText('neu:use')).toBe('neu:use');
  });
});

describe('ohne Netz nicht geladen ist nicht leer (LLH-2376)', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue(authWertFixture(adminFixture()));
  });
  afterEach(() => setzeOnline(true));

  it('ohne Netz, ohne Stand: Ladefehler statt Leertext', async () => {
    setzeOnline(false);
    stelleBereit();
    renderSeiten();
    expect(await screen.findByText('Anbindungen nicht ladbar')).toBeInTheDocument();
    expect(document.querySelector('.ant-spin')).toBeNull();
  });
});
