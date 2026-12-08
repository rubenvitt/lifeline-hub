import { http, HttpResponse } from 'msw';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { einsatzFixture } from '../../test/fixtures';
import { renderMitProviders } from '../../test/utils';
import type { EinsatzAnzeige } from '../../api/types';
import { einsatzKeys } from '../../api/queryKeys';
import EinsatzHelfer from './EinsatzHelfer';

/** Den Inhalt des QR-Codes kann jsdom nicht lesen: das Doppel legt ihn offen. */
vi.mock('qrcode.react', () => ({
  QRCodeSVG: ({ value }: { value: string }) => <svg data-testid="qr" data-value={value} />,
}));

/** Bereich „Helfer“ der Geräte-Sektion (Helfer-App, Spec „Oberfläche“). */

const EINSATZ = einsatzFixture({ id: 1, bezeichnung: 'Hochwasser Weser' });
const ZIEL = { kind: 'vehicle', id: 7, name: 'Rotkreuz 1/83-1' };

const helfer = (id: number, state: string, extra: Record<string, unknown> = {}) => ({
  id,
  state,
  display_name: `Kraft ${id}`,
  created_at: '2026-11-25 08:00:00',
  expires_at: '2026-11-25 20:00:00',
  is_tracker: false,
  paused: false,
  person_requested: false,
  wants_tracking: true,
  via_device: false,
  qualifications: [],
  target: ZIEL,
  ...extra,
});

interface Aufbau {
  helpers?: unknown[];
  invitation?: unknown;
  /** Ortungsfreigabe der Übersicht; Vorgabe: Ortung an, Personen aus. */
  tracking_enabled?: boolean;
  person_tracking_allowed?: boolean;
  /** Selbstanmeldung aus der App; Vorgabe zu. */
  enrollment_open?: boolean;
  /** Vermittlung möglich; Vorgabe ja. */
  relay_supported?: boolean;
  /** Nur am Spiegel: die führende Gegenstelle. */
  led_by?: string | null;
  bestaetigen?: (body: Record<string, unknown>, gid: number) => Response | undefined;
  /** Kräfte des Einsatzes; Vorgabe „Anna Berg“ und „Kraft 2“. */
  kraefte?: unknown[];
  /** Der Abruf der Übersicht scheitert (500). */
  abrufFehler?: boolean;
  /** Der Abruf der Übersicht wartet auf dieses Versprechen. */
  abrufWarten?: Promise<void>;
  /** Meldet den Beginn eines Abrufs, der auf `abrufWarten` wartet. */
  beimWarten?: () => void;
}

function stelleBereit(a: Aufbau = {}) {
  const aufrufe: { pfad: string; body: unknown }[] = [];
  server.use(
    http.get('/api/incidents/1/helpers', async () => {
      if (a.abrufWarten) {
        a.beimWarten?.();
        await a.abrufWarten;
      }
      if (a.abrufFehler) return HttpResponse.json({ error: 'Kaputt' }, { status: 500 });
      return HttpResponse.json({
        helpers: a.helpers ?? [],
        invitation: a.invitation ?? null,
        tracking_enabled: a.tracking_enabled ?? true,
        person_tracking_allowed: a.person_tracking_allowed ?? false,
        enrollment_open: a.enrollment_open ?? false,
        relay_supported: a.relay_supported ?? true,
        led_by: a.led_by ?? null,
      });
    }),
    http.put('/api/incidents/1/helpers/enrollment', async ({ request }) => {
      const body = await request.json();
      aufrufe.push({ pfad: 'selbstanmeldung', body });
      a.enrollment_open = (body as { open: boolean }).open;
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/api/incidents/1/units', () => HttpResponse.json([{ id: 4, name: 'Zug 1' }])),
    http.get('/api/incidents/1/vehicles', () =>
      HttpResponse.json([
        { id: 7, funkrufname: 'Rotkreuz 1/83-1', beendet_als: null },
        { id: 8, funkrufname: 'Rotkreuz 1/83-2', beendet_als: null },
      ]),
    ),
    http.get('/api/incidents/1/personnel', () =>
      HttpResponse.json(
        a.kraefte ?? [
          { id: 31, name: 'Anna Berg' },
          { id: 32, name: 'Kraft 2' },
        ],
      ),
    ),
    // Der Bestätigen-Dialog: Funktion nach Katalog, „Aus Stammdaten“.
    http.get('/api/qualifications', () => HttpResponse.json([])),
    http.get('/api/personnel', () => HttpResponse.json([])),
    http.post('/api/incidents/1/helpers/invitations', async ({ request }) => {
      const body = await request.json();
      aufrufe.push({ pfad: 'einladen', body });
      return HttpResponse.json(
        {
          id: 9,
          code: 'ABCD2345',
          url: null,
          expires_at: '2026-11-25 12:00:00',
          review_access: false,
        },
        { status: 201 },
      );
    }),
    http.post('/api/incidents/1/helpers/:gid/confirm', async ({ request, params }) => {
      const body = (await request.json()) as Record<string, unknown>;
      aufrufe.push({ pfad: `bestaetigen/${String(params.gid)}`, body });
      const antwort = a.bestaetigen?.(body, Number(params.gid));
      if (antwort) return antwort;
      return HttpResponse.json(
        helfer(Number(params.gid), 'aktiv', { is_tracker: body.is_tracker }),
      );
    }),
  );
  return { aufrufe };
}

/**
 * Ist jeder Dialog zu? jsdom kennt kein `transitionend`: antd beginnt das Ausblenden
 * (`ant-zoom-leave`), beendet es aber nie (wie `stammdaten/verwaltungstabellen.test.tsx`).
 */
function dialogeZu(): boolean {
  return [...document.querySelectorAll('.ant-modal')].every((m) =>
    m.classList.contains('ant-zoom-leave'),
  );
}

/** Ein Spiegel: eine andere Instanz führt den Einsatz (`istSpiegel`); dort darf niemand handeln. */
const SPIEGEL = { ...EINSATZ, spiegel: {} } as EinsatzAnzeige;

function rendern(darf = true, einsatz = EINSATZ) {
  return renderMitProviders(<EinsatzHelfer einsatzId={1} einsatz={einsatz} darf={darf} />);
}

/** Die Gruppe „Wartende Helfer“ bzw. „Angemeldete Helfer“. */
async function gruppe(name: 'wartet' | 'angemeldet'): Promise<HTMLElement> {
  await waitFor(() =>
    expect(document.querySelector(`[data-lfh="helfer-gruppe-${name}"]`)).not.toBeNull(),
  );
  return document.querySelector<HTMLElement>(`[data-lfh="helfer-gruppe-${name}"]`)!;
}

describe('EinsatzHelfer (Helfer-App)', () => {
  it('lädt ein und zeigt QR, Code und Gültigkeit', async () => {
    const { aufrufe } = stelleBereit();
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: /Helfer einladen/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Einladen' }));

    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).toEqual({ valid_minutes: 240 });
    const blatt = await screen.findByTestId('helfer-einladung');
    expect(within(blatt).getByTestId('qr')).toHaveAttribute(
      'data-value',
      `${window.location.origin}/helfer#ABCD2345`,
    );
    expect(within(blatt).getByText('ABCD-2345')).toBeInTheDocument();
    expect(blatt.textContent).toMatch(/Gültig bis .+, für beliebig viele Helfer/);
    // Das Blatt „Helfer anmelden“ druckt über die Druckwurzel.
    expect(blatt).toHaveAttribute('data-lfh', 'druckwurzel');
    expect(within(blatt).getAllByRole('listitem')).toHaveLength(3);
  });

  it('lässt „Helfer einladen“ auch ohne Ortung der Organisation zu', async () => {
    stelleBereit({ tracking_enabled: false });
    rendern();
    expect(await screen.findByRole('button', { name: /Helfer einladen/ })).toBeEnabled();
  });

  it('ordnet wartende vor angemeldeten Helfern', async () => {
    stelleBereit({
      helpers: [helfer(1, 'aktiv', { is_tracker: true }), helfer(2, 'unbestaetigt')],
    });
    rendern();
    await screen.findByText('Wartende Helfer');
    const namen = screen.getAllByText(/^Kraft \d$/).map((n) => n.textContent);
    expect(namen).toEqual(['Kraft 2', 'Kraft 1']);
    expect(screen.getByText('Angemeldete Helfer')).toBeInTheDocument();
  });

  it('bestätigt als Ortungsgerät, wenn das Ziel frei ist', async () => {
    const { aufrufe } = stelleBereit({ helpers: [helfer(2, 'unbestaetigt')] });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('checkbox')).toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toEqual({
      pfad: 'bestaetigen/2',
      body: {
        admit: { strength_position: 'mannschaft' },
        is_tracker: true,
        expected_target: { kind: 'vehicle', id: 7 },
      },
    });
  });

  it('nennt den Halter bei belegtem Ziel und ersetzt auf Wunsch', async () => {
    const { aufrufe } = stelleBereit({
      helpers: [helfer(2, 'unbestaetigt'), helfer(5, 'aktiv', { display_name: 'Jan Alt' })],
      bestaetigen: (body) =>
        body.replace
          ? undefined
          : HttpResponse.json(
              { error: 'Belegt', reason: 'tracker_taken', holder: 5 },
              { status: 409 },
            ),
    });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    expect(
      await within(dialog).findByText(
        'Rotkreuz 1/83-1 hat schon ein Ortungsgerät (Jan Alt). Ersetzen?',
      ),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ersetzen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe[1].body).toEqual({
      admit: { strength_position: 'mannschaft' },
      is_tracker: true,
      replace: true,
      expected_target: { kind: 'vehicle', id: 7 },
    });
  });

  it('ortet nach belegtem Ziel auf Wunsch nur die Person, wenn sie geortet werden darf', async () => {
    const { aufrufe } = stelleBereit({
      helpers: [
        helfer(2, 'unbestaetigt', { person_requested: true }),
        helfer(5, 'aktiv', { display_name: 'Jan Alt' }),
      ],
      person_tracking_allowed: true,
      bestaetigen: (body) =>
        body.is_tracker
          ? HttpResponse.json(
              { error: 'Belegt', reason: 'tracker_taken', holder: 5 },
              { status: 409 },
            )
          : undefined,
    });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    expect(
      await within(dialog).findByText(
        'Rotkreuz 1/83-1 hat schon ein Ortungsgerät (Jan Alt). Ersetzen oder nur Person orten?',
      ),
    ).toBeInTheDocument();
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Nur Person orten' }));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe[1].body).toEqual({
      admit: { strength_position: 'mannschaft' },
      is_tracker: false,
      expected_target: { kind: 'vehicle', id: 7 },
    });
  });

  it('bietet „Nur Person orten“ nicht an, wenn die Organisation keine Personenortung erlaubt', async () => {
    stelleBereit({
      helpers: [
        helfer(2, 'unbestaetigt', { person_requested: true }),
        helfer(5, 'aktiv', { display_name: 'Jan Alt' }),
      ],
      person_tracking_allowed: false,
      bestaetigen: () =>
        HttpResponse.json({ error: 'Belegt', reason: 'tracker_taken', holder: 5 }, { status: 409 }),
    });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    expect(await within(dialog).findByRole('button', { name: 'Ersetzen' })).toBeInTheDocument();
    expect(
      within(dialog).queryByRole('button', { name: 'Nur Person orten' }),
    ).not.toBeInTheDocument();
  });

  it('bietet „Ortungsgerät“ nicht an, wenn die Kraft keine Ortung gewählt hat', async () => {
    const { aufrufe } = stelleBereit({
      helpers: [helfer(2, 'unbestaetigt', { wants_tracking: false })],
    });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    const haken = within(dialog).getByRole('checkbox');
    expect(haken).toBeDisabled();
    expect(haken).not.toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).toEqual({
      admit: { strength_position: 'mannschaft' },
      is_tracker: false,
      expected_target: { kind: 'vehicle', id: 7 },
    });
  });

  it('wählt „Ortungsgerät“ ohne Ziel weder vor noch an, erst mit gewähltem Ziel', async () => {
    const { aufrufe } = stelleBereit({ helpers: [helfer(2, 'unbestaetigt', { target: null })] });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    const haken = within(dialog).getByRole('checkbox');
    expect(haken).toBeDisabled();
    expect(haken).not.toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).toEqual({
      admit: { strength_position: 'mannschaft' },
      is_tracker: false,
    });
  });

  it('gibt „Ortungsgerät“ frei, sobald die Leitung einem Helfer ohne Ziel eines wählt', async () => {
    const { aufrufe } = stelleBereit({ helpers: [helfer(2, 'unbestaetigt', { target: null })] });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Ziel' }));
    await userEvent.click(await screen.findByTitle('Einheit Zug 1'));
    const haken = within(dialog).getByRole('checkbox');
    await waitFor(() => expect(haken).toBeEnabled());
    await userEvent.click(haken);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).toEqual({
      admit: { strength_position: 'mannschaft' },
      is_tracker: true,
      target: { kind: 'unit', id: 4 },
    });
  });

  it('schickt die Person einer aufgenommenen Kraft beim Ändern wieder mit', async () => {
    const { aufrufe } = stelleBereit({
      helpers: [helfer(5, 'aktiv', { person: { id: 31, name: 'Anna Berg' } })],
      person_tracking_allowed: false,
    });
    rendern();
    await userEvent.click(
      await screen.findByRole('button', { name: 'Aktionen zu Helfer Kraft 5' }),
    );
    await userEvent.click(await screen.findByText('Ändern …'));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).toMatchObject({ person_id: 31 });
  });

  it('fragt vor einer neuen Einladung, solange eine gültige besteht', async () => {
    stelleBereit({
      invitation: { id: 3, expires_at: '2026-11-25 20:00:00', review_access: false },
    });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: /Helfer einladen/ }));
    expect(
      (
        await screen.findAllByText(
          'Neue Einladung anlegen? Gedruckte QR-Codes der bisherigen Einladung werden ungültig.',
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Einladen' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Neue Einladung' }));
    expect(await screen.findByRole('button', { name: 'Einladen' })).toBeInTheDocument();
  });

  it('zeigt am Review-Einsatz den Hinweis statt Gültigkeit und Knöpfen', async () => {
    stelleBereit({
      invitation: { id: 9, expires_at: '9999-12-31 23:59:59', review_access: true },
    });
    rendern();
    const hinweis = await screen.findByTestId('helfer-review-zugang');
    expect(hinweis).toHaveTextContent('Review-Zugang');
    expect(hinweis).toHaveTextContent(
      'Diese Einladung verwaltet der Server; sie läuft nicht ab, und wer sich darüber anmeldet, ' +
        'wird ohne Einsatzverwaltung bestätigt. Abschalten: den Schalter ' +
        'LIFELINE_REVIEW_ZUGANG_CODE entfernen und neu starten.',
    );
    expect(screen.queryByText(/Einladung gültig bis/)).not.toBeInTheDocument();
    expect(screen.queryByText(/9999/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Einladung widerrufen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Helfer einladen/ })).not.toBeInTheDocument();
    // Die Selbstanmeldung aus der App bleibt bedienbar.
    expect(screen.getByRole('switch', { name: 'Selbstanmeldung aus der App' })).toBeEnabled();
  });

  it('zeigt an einer gewöhnlichen Einladung keinen Review-Hinweis', async () => {
    stelleBereit({
      invitation: { id: 3, expires_at: '2026-11-25 20:00:00', review_access: false },
    });
    rendern();
    expect(await screen.findByText(/Einladung gültig bis/)).toBeInTheDocument();
    expect(screen.queryByTestId('helfer-review-zugang')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Helfer einladen/ })).toBeInTheDocument();
  });

  it('schließt den Dialog mit dem Code nicht per Escape', async () => {
    stelleBereit();
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: /Helfer einladen/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Einladen' }));
    await screen.findByTestId('helfer-einladung');
    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Helfer anmelden' }), {
      key: 'Escape',
      code: 'Escape',
      keyCode: 27,
    });
    await new Promise((r) => setTimeout(r, 400));
    // Schließt der Dialog, trägt er die Austrittsanimation (jsdom entfernt ihn danach nicht mehr).
    expect(screen.getByTestId('helfer-einladung').closest('.ant-modal')).not.toHaveClass(
      'ant-zoom-leave',
    );
    // Schließen geht nur über den ausdrücklichen Knopf.
    expect(screen.getByRole('button', { name: 'Fertig' })).toBeEnabled();
  });

  it('behält bei einem gescheiterten Neuabruf den letzten Stand und nennt den Fehler', async () => {
    let abrufe = 0;
    stelleBereit({
      helpers: [helfer(2, 'unbestaetigt')],
      invitation: { id: 3, expires_at: '2026-11-25 20:00:00', review_access: false },
    });
    server.use(
      http.get('/api/incidents/1/helpers', () => {
        abrufe += 1;
        if (abrufe > 1) return HttpResponse.json({ error: 'Kaputt' }, { status: 500 });
        return HttpResponse.json({
          helpers: [helfer(2, 'unbestaetigt')],
          invitation: { id: 3, expires_at: '2026-11-25 20:00:00', review_access: false },
          tracking_enabled: true,
          person_tracking_allowed: false,
        });
      }),
      http.post('/api/incidents/1/helpers/invitations/3/revoke', () =>
        HttpResponse.json({}, { status: 200 }),
      ),
    );
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Einladung widerrufen' }));
    expect(await screen.findByText(/Helfer nicht aktualisiert/)).toBeInTheDocument();
    expect(screen.getByText('Kraft 2')).toBeInTheDocument();
    expect(screen.queryByText('Helfer nicht ladbar')).not.toBeInTheDocument();
  });

  it('zeigt beim nächsten Helfer dessen Ziel, nicht das des vorigen', async () => {
    stelleBereit({
      helpers: [
        helfer(2, 'unbestaetigt'),
        helfer(3, 'unbestaetigt', { target: { kind: 'unit', id: 4, name: 'Zug 1' } }),
      ],
    });
    rendern();
    const knoepfe = await screen.findAllByRole('button', { name: 'Bestätigen …' });
    await userEvent.click(knoepfe[0]);
    let dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTitle('Fahrzeug Rotkreuz 1/83-1')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(dialogeZu()).toBe(true));

    await userEvent.click(knoepfe[1]);
    await waitFor(() =>
      expect(screen.getByText('Helfer bestätigen — Kraft 3')).toBeInTheDocument(),
    );
    dialog = screen.getByText('Helfer bestätigen — Kraft 3').closest<HTMLElement>('.ant-modal')!;
    expect(within(dialog).getByTitle('Einheit Zug 1')).toBeInTheDocument();
    expect(within(dialog).queryByTitle('Fahrzeug Rotkreuz 1/83-1')).not.toBeInTheDocument();
  });

  it('lässt die Leitung das Ziel beim Bestätigen ändern', async () => {
    const { aufrufe } = stelleBereit({ helpers: [helfer(2, 'unbestaetigt')] });
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    // Vorbelegt mit der Wahl des Helfers.
    const ziel = within(dialog).getByRole('combobox', { name: 'Ziel' });
    expect(within(dialog).getByTitle('Fahrzeug Rotkreuz 1/83-1')).toBeInTheDocument();
    await userEvent.click(ziel);
    await userEvent.click(await screen.findByTitle('Einheit Zug 1'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].body).toEqual({
      admit: { strength_position: 'mannschaft' },
      target: { kind: 'unit', id: 4 },
      is_tracker: true,
      expected_target: { kind: 'vehicle', id: 7 },
    });
  });

  it('zeigt nach einem Zieltausch des Helfers den neuen Stand und bestätigt ihn erst danach', async () => {
    // Der Helfer wechselt auf das Fahrzeug 8, während der Dialog offen ist (LLH-2194).
    const neu = helfer(2, 'unbestaetigt', {
      target: { kind: 'vehicle', id: 8, name: 'Rotkreuz 1/83-2' },
    });
    const aufbau: Aufbau = {
      helpers: [helfer(2, 'unbestaetigt')],
      bestaetigen: (body) => {
        const gesehen = body.expected_target as { id: number } | undefined;
        if (gesehen?.id === 8) return undefined;
        aufbau.helpers = [neu];
        return HttpResponse.json(
          { error: 'Der Helfer hat sein Ziel inzwischen geändert', reason: 'target_changed' },
          { status: 409 },
        );
      },
    };
    const { aufrufe } = stelleBereit(aufbau);
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));

    expect(
      await within(dialog).findByText(
        'Kraft 2 hat das Ziel geändert: jetzt Fahrzeug Rotkreuz 1/83-2 (vorher Fahrzeug Rotkreuz 1/83-1). Bitte prüfen und erneut bestätigen.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByTitle('Fahrzeug Rotkreuz 1/83-2')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe[1].body).toEqual({
      admit: { strength_position: 'mannschaft' },
      is_tracker: true,
      expected_target: { kind: 'vehicle', id: 8 },
    });
  });

  it('verwirft den Ortungsgerät-Konflikt des alten Ziels nach einem Zieltausch', async () => {
    const neu = helfer(2, 'unbestaetigt', {
      target: { kind: 'vehicle', id: 8, name: 'Rotkreuz 1/83-2' },
    });
    const alt = helfer(5, 'aktiv', { display_name: 'Jan Alt' });
    const aufbau: Aufbau = {
      helpers: [helfer(2, 'unbestaetigt'), alt],
      bestaetigen: (body) => {
        if (!body.replace) {
          return HttpResponse.json(
            { error: 'Belegt', reason: 'tracker_taken', holder: 5 },
            { status: 409 },
          );
        }
        aufbau.helpers = [neu, alt];
        return HttpResponse.json(
          { error: 'Ziel geändert', reason: 'target_changed' },
          { status: 409 },
        );
      },
    };
    stelleBereit(aufbau);
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Ersetzen' }));

    await within(dialog).findByText(/hat das Ziel geändert/);
    expect(within(dialog).queryByRole('button', { name: 'Ersetzen' })).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/hat schon ein Ortungsgerät/)).not.toBeInTheDocument();
  });

  it('setzt „Ortungsgerät“ nach einem Zieltausch auf die Vorgabe des neuen Ziels', async () => {
    // Das alte Ziel hat schon ein Ortungsgerät, das neue nicht.
    const neu = helfer(2, 'unbestaetigt', {
      target: { kind: 'vehicle', id: 8, name: 'Rotkreuz 1/83-2' },
    });
    const halter = helfer(5, 'aktiv', { display_name: 'Jan Alt', is_tracker: true });
    const aufbau: Aufbau = {
      helpers: [helfer(2, 'unbestaetigt'), halter],
      bestaetigen: () => {
        aufbau.helpers = [neu, halter];
        return HttpResponse.json(
          { error: 'Ziel geändert', reason: 'target_changed' },
          { status: 409 },
        );
      },
    };
    stelleBereit(aufbau);
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('checkbox')).not.toBeChecked();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));

    await within(dialog).findByText(/hat das Ziel geändert/);
    expect(within(dialog).getByRole('checkbox')).toBeChecked();
  });

  it('sagt es, wenn der neue Stand nach einem Zieltausch nicht zu laden ist', async () => {
    const aufbau: Aufbau = {
      helpers: [helfer(2, 'unbestaetigt')],
      bestaetigen: () => {
        aufbau.abrufFehler = true;
        return HttpResponse.json(
          { error: 'Ziel geändert', reason: 'target_changed' },
          { status: 409 },
        );
      },
    };
    stelleBereit(aufbau);
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));

    expect(
      await within(dialog).findByText(
        'Kraft 2 hat das Ziel geändert, der neue Stand ließ sich nicht laden. Bitte den Dialog schließen und neu öffnen.',
      ),
    ).toBeInTheDocument();
  });

  it('öffnet den Dialog nicht wieder, wenn die Leitung während des Neuabrufs abbricht', async () => {
    let weiter = () => {};
    let wartet = false;
    const neu = helfer(2, 'unbestaetigt', {
      target: { kind: 'vehicle', id: 8, name: 'Rotkreuz 1/83-2' },
    });
    const aufbau: Aufbau = {
      helpers: [helfer(2, 'unbestaetigt')],
      bestaetigen: () => {
        aufbau.helpers = [neu];
        aufbau.abrufWarten = new Promise<void>((fertig) => {
          weiter = fertig;
        });
        aufbau.beimWarten = () => {
          wartet = true;
        };
        return HttpResponse.json(
          { error: 'Ziel geändert', reason: 'target_changed' },
          { status: 409 },
        );
      },
    };
    stelleBereit(aufbau);
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    // Die Bestätigung ist abgelehnt, der Neuabruf hängt.
    await waitFor(() => expect(wartet).toBe(true));
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toBeEnabled(),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    weiter();

    await waitFor(() => expect(dialogeZu()).toBe(true));
    // Der späte Neuabruf öffnet ihn nicht wieder.
    await new Promise((fertig) => setTimeout(fertig, 300));
    expect(dialogeZu()).toBe(true);
    expect(screen.queryByText(/hat das Ziel geändert/)).not.toBeInTheDocument();
  });

  it('zeigt ohne Recht keine Handlungen', async () => {
    stelleBereit({ helpers: [helfer(2, 'unbestaetigt')] });
    rendern(false);
    await screen.findByText('Wartende Helfer');
    expect(screen.queryByRole('button', { name: /Helfer einladen/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bestätigen …' })).not.toBeInTheDocument();
  });

  it('zeigt die Selbstanmeldung aus der App als Schalter und schaltet sie', async () => {
    const { aufrufe } = stelleBereit({ enrollment_open: true });
    rendern();
    const schalter = await screen.findByRole('switch', { name: 'Selbstanmeldung aus der App' });
    expect(schalter).toBeChecked();
    await userEvent.click(schalter);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toEqual({ pfad: 'selbstanmeldung', body: { open: false } });
    await waitFor(() => expect(schalter).not.toBeChecked());
  });

  it('zeigt am wartenden Helfer Profil, Telefon, Wunschziel, Ortungswunsch und Vermittlung', async () => {
    stelleBereit({
      helpers: [
        helfer(2, 'unbestaetigt', {
          display_name: 'Kim Beispiel',
          qualifications: ['Sanitäter', 'Fahrer C1'],
          phone: '+49 151 / 000-000 00',
          relayed_by: 'KV Musterstadt',
        }),
        helfer(3, 'unbestaetigt', {
          display_name: 'Sam Probe',
          wants_tracking: false,
          target: null,
        }),
      ],
    });
    rendern();
    const wartet = await gruppe('wartet');
    await within(wartet).findByText('Kim Beispiel');
    const [kim, sam] = [...wartet.querySelectorAll<HTMLElement>('[data-lfh="helfer-eintrag"]')];
    expect(within(kim).getByText('Sanitäter')).toBeInTheDocument();
    expect(within(kim).getByText('Fahrer C1')).toBeInTheDocument();
    expect(within(kim).getByRole('link', { name: 'Kim Beispiel anrufen' })).toHaveAttribute(
      'href',
      'tel:+4915100000000',
    );
    expect(within(kim).getByText('Wunschziel Rotkreuz 1/83-1')).toBeInTheDocument();
    expect(within(kim).getByText('möchte geortet werden')).toBeInTheDocument();
    expect(within(kim).getByText('über KV Musterstadt (Hub)')).toBeInTheDocument();

    expect(within(sam).getByText('ohne Wunschziel')).toBeInTheDocument();
    expect(within(sam).queryByText('möchte geortet werden')).not.toBeInTheDocument();
    expect(within(sam).queryByRole('link')).not.toBeInTheDocument();
    expect(within(sam).queryByText(/\(Hub\)/)).not.toBeInTheDocument();
  });

  it('kennzeichnet einen angemeldeten Helfer mit Person als „Kraft“', async () => {
    stelleBereit({
      helpers: [helfer(5, 'aktiv', { person: { id: 31, name: 'Anna Berg' } }), helfer(6, 'aktiv')],
    });
    rendern();
    const angemeldet = await gruppe('angemeldet');
    await within(angemeldet).findByText('Kraft 5');
    const [mitPerson, ohnePerson] = [
      ...angemeldet.querySelectorAll<HTMLElement>('[data-lfh="helfer-eintrag"]'),
    ];
    expect(within(mitPerson).getByText('Kraft')).toBeInTheDocument();
    expect(within(ohnePerson).queryByText('Kraft')).not.toBeInTheDocument();
  });

  it('bietet „Alle bestätigen“ erst ab zwei Wartenden an', async () => {
    stelleBereit({ helpers: [helfer(2, 'unbestaetigt')] });
    rendern();
    await gruppe('wartet');
    expect(screen.queryByRole('button', { name: 'Alle bestätigen' })).not.toBeInTheDocument();
  });

  it('bestätigt alle Wartenden; eine Ablehnung lässt genau diese Person warten', async () => {
    const aufbau: Aufbau = {
      helpers: [
        helfer(2, 'unbestaetigt'),
        helfer(3, 'unbestaetigt', { wants_tracking: false }),
        helfer(4, 'unbestaetigt', { target: null }),
      ],
      kraefte: [{ id: 31, name: 'Anna Berg' }],
      bestaetigen: (_body, gid) => {
        if (gid === 3) {
          return HttpResponse.json(
            { error: 'Belegt', reason: 'tracker_taken', holder: 9 },
            { status: 409 },
          );
        }
        aufbau.helpers = (aufbau.helpers as { id: number }[]).map((h) =>
          h.id === gid ? { ...h, state: 'aktiv' } : h,
        );
        return undefined;
      },
    };
    const { aufrufe } = stelleBereit(aufbau);
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Alle bestätigen' }));

    await waitFor(() => expect(aufrufe).toHaveLength(3));
    // Nacheinander, mit den Vorgaben des Servers für die Kraft.
    expect(aufrufe.map((a) => a.pfad)).toEqual(['bestaetigen/2', 'bestaetigen/3', 'bestaetigen/4']);
    expect(aufrufe[0].body).toEqual({
      admit: {},
      expected_target: { kind: 'vehicle', id: 7 },
      is_tracker: true,
    });
    expect(aufrufe[1].body).toEqual({
      admit: {},
      expected_target: { kind: 'vehicle', id: 7 },
      is_tracker: false,
    });
    expect(aufrufe[2].body).toEqual({ admit: {}, is_tracker: false });

    const meldung = await screen.findByTestId('helfer-nicht-bestaetigt');
    expect(meldung.textContent).toBe('1 nicht bestätigt');
    const wartet = await gruppe('wartet');
    await waitFor(() =>
      expect(
        [...wartet.querySelectorAll('[data-lfh="helfer-name"]')].map((n) => n.textContent),
      ).toEqual(['Kraft 3']),
    );
  });

  /** Zwei Wartende, „Kraft 3“ scheitert beim ersten Bestätigen (409), danach nicht mehr. */
  function zweiWartendeEinerScheitert(): Aufbau {
    let versuche = 0;
    const aufbau: Aufbau = {
      helpers: [helfer(2, 'unbestaetigt'), helfer(3, 'unbestaetigt', { wants_tracking: false })],
      kraefte: [{ id: 31, name: 'Anna Berg' }],
      bestaetigen: (_body, gid) => {
        if (gid === 3 && versuche++ === 0) {
          return HttpResponse.json(
            { error: 'Belegt', reason: 'tracker_taken', holder: 9 },
            { status: 409 },
          );
        }
        aufbau.helpers = (aufbau.helpers as { id: number }[]).map((h) =>
          h.id === gid ? { ...h, state: 'aktiv' } : h,
        );
        return undefined;
      },
    };
    return aufbau;
  }

  it('nimmt die Meldung „nicht bestätigt“ weg, sobald der Gescheiterte einzeln bestätigt ist', async () => {
    const aufbau = zweiWartendeEinerScheitert();
    stelleBereit(aufbau);
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Alle bestätigen' }));
    const meldung = await screen.findByTestId('helfer-nicht-bestaetigt');
    expect(meldung.textContent).toBe('1 nicht bestätigt');

    await userEvent.click(await screen.findByRole('button', { name: 'Bestätigen …' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Bestätigen' }));
    await waitFor(() => expect(screen.queryByTestId('helfer-nicht-bestaetigt')).toBeNull());
  });

  it('hält die Meldung „nicht bestätigt“ nicht mit einem neu Wartenden am Leben', async () => {
    const aufbau = zweiWartendeEinerScheitert();
    stelleBereit(aufbau);
    const { client } = rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Alle bestätigen' }));
    expect((await screen.findByTestId('helfer-nicht-bestaetigt')).textContent).toBe(
      '1 nicht bestätigt',
    );

    // „Kraft 3“ ist anderswo abgelehnt, „Kraft 7“ wartet neu (Live-Abgleich).
    aufbau.helpers = [
      helfer(2, 'aktiv'),
      helfer(3, 'abgelehnt'),
      helfer(7, 'unbestaetigt', { created_at: '2026-11-25 09:00:00' }),
    ];
    await client.invalidateQueries({ queryKey: einsatzKeys.helfer(1) });
    await waitFor(() =>
      expect(
        [
          ...document.querySelectorAll(
            '[data-lfh="helfer-gruppe-wartet"] [data-lfh="helfer-name"]',
          ),
        ].map((n) => n.textContent),
      ).toEqual(['Kraft 7']),
    );
    expect(screen.queryByTestId('helfer-nicht-bestaetigt')).toBeNull();
  });

  // „Alle bestätigen“ nimmt jede Person als Kraft auf (LLH-2525, `helfer.rs` `bestaetigen`):
  // ohne Schreibrecht in Personal fehlt der Knopf; wessen Ziel das Recht fehlt, wartet weiter.
  it('eigene Rolle ohne Schreibrecht in Personal: kein „Alle bestätigen“', async () => {
    stelleBereit({ helpers: [helfer(2, 'unbestaetigt'), helfer(3, 'unbestaetigt')] });
    rendern(true, einsatzFixture({ meine_rechte: ['incident:helpers', 'module:fahrzeuge:write'] }));
    await gruppe('wartet');
    expect(screen.getAllByRole('button', { name: 'Bestätigen …' })).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Alle bestätigen' })).not.toBeInTheDocument();
  });

  it('„Alle bestätigen“ lässt Wartende ohne Recht am Ziel warten', async () => {
    const aufbau: Aufbau = {
      helpers: [
        helfer(2, 'unbestaetigt'),
        helfer(3, 'unbestaetigt', { target: { kind: 'unit', id: 4, name: 'Sanitätszug 1' } }),
      ],
      kraefte: [],
    };
    const { aufrufe } = stelleBereit(aufbau);
    rendern(
      true,
      einsatzFixture({
        meine_rechte: ['incident:helpers', 'module:personal:write', 'module:einheiten:write'],
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Alle bestätigen' }));
    const meldung = await screen.findByTestId('helfer-nicht-bestaetigt');
    expect(meldung.textContent).toBe('1 nicht bestätigt');
    expect(aufrufe.map((a) => a.pfad)).toEqual(['bestaetigen/3']);
  });

  // Ein Fahrzeug kann zu einer Einheit gehören (Server fordert dann auch Einheiten); die Liste
  // kennt die Einheit nicht, also wartet es ohne Einheiten auf den Dialog.
  it('„Alle bestätigen“ lässt Wartende mit Fahrzeug ohne Schreibrecht in Einheiten warten', async () => {
    const aufbau: Aufbau = {
      helpers: [helfer(2, 'unbestaetigt'), helfer(3, 'unbestaetigt', { target: null })],
      kraefte: [],
    };
    const { aufrufe } = stelleBereit(aufbau);
    rendern(
      true,
      einsatzFixture({
        meine_rechte: ['incident:helpers', 'module:personal:write', 'module:fahrzeuge:write'],
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Alle bestätigen' }));
    const meldung = await screen.findByTestId('helfer-nicht-bestaetigt');
    expect(meldung.textContent).toBe('1 nicht bestätigt');
    expect(aufrufe.map((a) => a.pfad)).toEqual(['bestaetigen/3']);
  });

  it('„Alle bestätigen“ lässt Wartende mit gleichnamiger Kraft im Einsatz warten', async () => {
    const aufbau: Aufbau = {
      helpers: [
        helfer(2, 'unbestaetigt'),
        helfer(5, 'unbestaetigt', { display_name: 'Kim Neu' }),
        helfer(6, 'unbestaetigt', { display_name: ' kim  neu' }),
      ],
      // „Kraft 2“ steht schon im Einsatz; „Kim Neu“ entstünde mit dem ersten Bestätigen.
      kraefte: [
        { id: 31, name: 'Anna Berg' },
        { id: 32, name: 'kraft 2' },
      ],
      bestaetigen: (_body, gid) => {
        aufbau.helpers = (aufbau.helpers as { id: number }[]).map((h) =>
          h.id === gid ? { ...h, state: 'aktiv' } : h,
        );
        return undefined;
      },
    };
    const { aufrufe } = stelleBereit(aufbau);
    rendern();
    await userEvent.click(await screen.findByRole('button', { name: 'Alle bestätigen' }));

    const meldung = await screen.findByTestId('helfer-nicht-bestaetigt');
    expect(meldung.textContent).toBe('2 nicht bestätigt');
    expect(aufrufe.map((a) => a.pfad)).toEqual(['bestaetigen/5']);
    const wartet = await gruppe('wartet');
    await waitFor(() =>
      expect(
        [...wartet.querySelectorAll('[data-lfh="helfer-name"]')].map((n) => n.textContent),
      ).toEqual(['Kraft 2', ' kim  neu']),
    );
  });

  it('zeigt am Spiegel, wer entscheidet, und keine Handlung', async () => {
    stelleBereit({
      helpers: [helfer(2, 'unbestaetigt'), helfer(3, 'unbestaetigt'), helfer(5, 'aktiv')],
      led_by: 'ELW Musterstadt',
      enrollment_open: true,
    });
    rendern(false, SPIEGEL);
    expect(await screen.findByText('entscheidet ELW Musterstadt')).toBeInTheDocument();
    const wartet = await gruppe('wartet');
    expect(within(wartet).getAllByText('wartet am ELW')).toHaveLength(2);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Helfer einladen/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bestätigen …' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ablehnen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Alle bestätigen' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Alle Helfer abmelden/ })).not.toBeInTheDocument();
  });

  it('zeigt am Spiegel ohne Vermittlung nur „nur vor Ort per QR“', async () => {
    stelleBereit({
      helpers: [],
      led_by: 'ELW Musterstadt',
      relay_supported: false,
    });
    rendern(false, SPIEGEL);
    expect(await screen.findByText('nur vor Ort per QR')).toBeInTheDocument();
    expect(screen.queryByText(/entscheidet/)).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByText('Keine gültige Einladung')).not.toBeInTheDocument();
    expect(screen.queryByText('Noch kein Helfer angemeldet')).not.toBeInTheDocument();
  });
});
