import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import type { EinsatzAnzeige, HelferAnzeige } from '../../api/types';
import { einsatzFixture } from '../../test/fixtures';
import HelferBestaetigenDialog from './HelferBestaetigenDialog';

/** Dialog „Helfer bestätigen“ mit Kraftwahl (LLH-2393, Entwurf `Bestaetigen.dc.html`). */

const ZIEL = { kind: 'vehicle', id: 7, name: 'Rotkreuz 1/83-1' };

const helfer = (id: number, state: string, extra: Record<string, unknown> = {}) =>
  ({
    id,
    state,
    display_name: 'Kim Beispiel',
    created_at: '2026-12-03 08:00:00',
    expires_at: '2026-12-03 20:00:00',
    is_tracker: false,
    paused: false,
    person_requested: false,
    wants_tracking: true,
    via_device: false,
    qualifications: ['Fahrer C1', 'Sanitäter'],
    target: ZIEL,
    ...extra,
  }) as HelferAnzeige;

interface Aufbau {
  helpers?: HelferAnzeige[];
  tracking_enabled?: boolean;
  /** Kräfte des Einsatzes. */
  kraefte?: unknown[];
  /** Stammdaten-Personal im Dienst. */
  stamm?: unknown[];
  bestaetigen?: (body: Record<string, unknown>) => Response | undefined;
}

function stelleBereit(a: Aufbau = {}) {
  const aufrufe: Record<string, unknown>[] = [];
  server.use(
    http.get('/api/incidents/1/helpers', () =>
      HttpResponse.json({
        helpers: a.helpers ?? [],
        invitation: null,
        tracking_enabled: a.tracking_enabled ?? true,
        person_tracking_allowed: false,
        enrollment_open: false,
        relay_supported: true,
        led_by: null,
      }),
    ),
    http.get('/api/incidents/1/units', () =>
      HttpResponse.json([
        { id: 4, name: 'Sanitätszug 1' },
        { id: 5, name: 'Betreuungszug' },
      ]),
    ),
    http.get('/api/incidents/1/vehicles', () =>
      HttpResponse.json([
        { id: 7, funkrufname: 'Rotkreuz 1/83-1', beendet_als: null },
        { id: 8, funkrufname: 'Rotkreuz 1/83-2', beendet_als: null },
      ]),
    ),
    http.get('/api/incidents/1/personnel', () => HttpResponse.json(a.kraefte ?? [])),
    http.get('/api/personnel', () => HttpResponse.json(a.stamm ?? [])),
    http.get('/api/qualifications', () =>
      HttpResponse.json([
        // Katalogreihenfolge: Sanitäter vor Fahrer C1, anders als im Profil.
        { id: 1, label: 'Sanitäter', sortier: 10 },
        { id: 2, label: 'Fahrer C1', sortier: 20 },
      ]),
    ),
    http.post('/api/incidents/1/helpers/:gid/confirm', async ({ request, params }) => {
      const body = (await request.json()) as Record<string, unknown>;
      aufrufe.push(body);
      const antwort = a.bestaetigen?.(body);
      if (antwort) return antwort;
      return HttpResponse.json(helfer(Number(params.gid), 'aktiv'));
    }),
  );
  return { aufrufe };
}

function rendern(
  h: HelferAnzeige,
  onSchliessen = vi.fn(),
  einsatz: EinsatzAnzeige = einsatzFixture(),
) {
  renderMitProviders(
    <HelferBestaetigenDialog
      einsatzId={1}
      einsatz={einsatz}
      helfer={h}
      onSchliessen={onSchliessen}
    />,
  );
  return { onSchliessen };
}

async function dialog(): Promise<HTMLElement> {
  return screen.findByRole('dialog');
}

async function bestaetige(d: HTMLElement) {
  await userEvent.click(within(d).getByRole('button', { name: 'Bestätigen' }));
}

describe('HelferBestaetigenDialog', () => {
  it('nimmt als Kraft auf: Mannschaft und Funktion nach Katalogreihenfolge', async () => {
    const { aufrufe } = stelleBereit();
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    expect(screen.getByText('Helfer bestätigen — Kim Beispiel')).toBeInTheDocument();
    expect(within(d).getByRole('radio', { name: 'Als Kraft aufnehmen' })).toBeChecked();
    expect(within(d).getByRole('radio', { name: 'Mannschaft' })).toBeChecked();
    await waitFor(() =>
      expect(within(d).getByRole('combobox', { name: 'Funktion' })).toHaveValue('Sanitäter'),
    );
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toEqual({
      admit: { strength_position: 'mannschaft', function: 'Sanitäter' },
      is_tracker: true,
      expected_target: { kind: 'vehicle', id: 7 },
    });
  });

  it('schickt die gewählte Stärke mit', async () => {
    const { aufrufe } = stelleBereit();
    rendern(helfer(2, 'unbestaetigt', { qualifications: [] }));
    const d = await dialog();
    await userEvent.click(within(d).getByRole('radio', { name: 'Unterführer' }));
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0].admit).toEqual({ strength_position: 'unterfuehrer' });
  });

  it('zeigt eine Kraft gleichen Namens und nimmt sie auf Wunsch', async () => {
    const { aufrufe } = stelleBereit({
      kraefte: [
        { id: 40, name: 'Alex Muster', einheit_id: 5 },
        { id: 41, name: 'kim beispiel ', einheit_id: 4 },
      ],
    });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    expect(
      await within(d).findByText('Gleicher Name im Einsatz: kim beispiel · Sanitätszug 1'),
    ).toBeInTheDocument();
    await userEvent.click(within(d).getByRole('button', { name: 'Diese Kraft nehmen' }));

    expect(within(d).getByRole('radio', { name: 'Vorhandene Kraft' })).toBeChecked();
    expect(within(d).getByTitle('kim beispiel · Sanitätszug 1')).toBeInTheDocument();
    expect(within(d).queryByText(/Gleicher Name im Einsatz/)).not.toBeInTheDocument();
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toEqual({
      person_id: 41,
      is_tracker: true,
      expected_target: { kind: 'vehicle', id: 7 },
    });
  });

  it('nennt den Namenstreffer ohne Einheit und nur bei „Als Kraft aufnehmen“', async () => {
    stelleBereit({ kraefte: [{ id: 41, name: 'Kim Beispiel', einheit_id: null }] });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    expect(
      await within(d).findByText('Gleicher Name im Einsatz: Kim Beispiel'),
    ).toBeInTheDocument();
    // Nur bei „Als Kraft aufnehmen“.
    await userEvent.click(within(d).getByRole('radio', { name: 'Keine' }));
    expect(within(d).queryByText(/Gleicher Name im Einsatz/)).not.toBeInTheDocument();
  });

  it('zeigt keinen Namenstreffer für eine Kraft, die schon ein anderer Helfer hat', async () => {
    // Nicht wählbar unter „Vorhandene Kraft“: „Diese Kraft nehmen“ setzte eine fremde Person.
    stelleBereit({
      helpers: [
        helfer(2, 'unbestaetigt'),
        helfer(6, 'aktiv', { person: { id: 41, name: 'Kim Beispiel' } }),
      ],
      kraefte: [{ id: 41, name: 'Kim Beispiel', einheit_id: 4 }],
    });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    await waitFor(() =>
      expect(within(d).getByRole('combobox', { name: 'Funktion' })).toHaveValue('Sanitäter'),
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(within(d).queryByText(/Gleicher Name im Einsatz/)).not.toBeInTheDocument();
    expect(within(d).queryByRole('button', { name: 'Diese Kraft nehmen' })).toBeNull();
  });

  it('zeigt keinen Namenstreffer für eine entlassene Kraft', async () => {
    stelleBereit({
      kraefte: [{ id: 41, name: 'Kim Beispiel', beendet_at: '2026-12-03 09:00:00' }],
    });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    await waitFor(() =>
      expect(within(d).getByRole('combobox', { name: 'Funktion' })).toHaveValue('Sanitäter'),
    );
    expect(within(d).queryByText(/Gleicher Name im Einsatz/)).not.toBeInTheDocument();
  });

  it('ordnet eine vorhandene Kraft zu', async () => {
    const { aufrufe } = stelleBereit({
      kraefte: [{ id: 40, name: 'Alex Muster', einheit_id: 5 }],
    });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    await userEvent.click(within(d).getByRole('radio', { name: 'Vorhandene Kraft' }));
    // Pflicht: ohne Wahl kein Absenden.
    await bestaetige(d);
    expect(await within(d).findByText('Kraft fehlt')).toBeInTheDocument();
    await userEvent.click(within(d).getByRole('combobox', { name: 'Kraft im Einsatz' }));
    await userEvent.click(await screen.findByTitle('Alex Muster · Betreuungszug'));
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toMatchObject({ person_id: 40 });
    expect(aufrufe[0]).not.toHaveProperty('admit');
  });

  it('disponiert aus den Stammdaten, ohne schon disponierte Personen', async () => {
    const { aufrufe } = stelleBereit({
      kraefte: [{ id: 40, name: 'Alex Muster', personal_id: 52 }],
      stamm: [
        { id: 51, name: 'Sam Probe' },
        { id: 52, name: 'Alex Muster' },
      ],
    });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    await userEvent.click(within(d).getByRole('radio', { name: 'Aus Stammdaten' }));
    await userEvent.click(within(d).getByRole('combobox', { name: 'Person' }));
    await userEvent.click(await screen.findByTitle('Sam Probe'));
    expect(screen.queryByTitle('Alex Muster')).not.toBeInTheDocument();
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toEqual({
      personal_id: 51,
      is_tracker: true,
      expected_target: { kind: 'vehicle', id: 7 },
    });
  });

  it('bestätigt mit „Keine“ ohne Kraft', async () => {
    const { aufrufe } = stelleBereit();
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    await userEvent.click(within(d).getByRole('radio', { name: 'Keine' }));
    expect(within(d).queryByRole('combobox', { name: 'Funktion' })).not.toBeInTheDocument();
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toEqual({ is_tracker: true, expected_target: { kind: 'vehicle', id: 7 } });
  });

  it('wählt beim Ändern die zugeordnete Kraft vor', async () => {
    const { aufrufe } = stelleBereit({
      kraefte: [{ id: 41, name: 'Kim Beispiel', einheit_id: 4 }],
    });
    rendern(helfer(2, 'aktiv', { person: { id: 41, name: 'Kim Beispiel' } }));
    const d = await dialog();
    expect(within(d).getByRole('radio', { name: 'Vorhandene Kraft' })).toBeChecked();
    expect(await within(d).findByTitle('Kim Beispiel · Sanitätszug 1')).toBeInTheDocument();
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toMatchObject({ person_id: 41 });
  });

  it('nennt das Ziel am Ortungsgerät und sperrt es ohne Ortungswunsch', async () => {
    stelleBereit();
    rendern(helfer(2, 'unbestaetigt', { wants_tracking: false }));
    const d = await dialog();
    const haken = within(d).getByRole('checkbox', { name: 'Ortungsgerät für Rotkreuz 1/83-1' });
    expect(haken).toBeDisabled();
    expect(haken).not.toBeChecked();
  });

  it('sperrt das Ortungsgerät ohne Ortung der Organisation', async () => {
    stelleBereit({ tracking_enabled: false });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    await waitFor(() => expect(within(d).getByRole('checkbox')).toBeDisabled());
    expect(within(d).getByRole('checkbox')).not.toBeChecked();
  });

  it('verlangt das Ziel nur mit Ortungsgerät und bestätigt ohne Ziel', async () => {
    const { aufrufe } = stelleBereit();
    rendern(helfer(2, 'unbestaetigt', { target: null }));
    const d = await dialog();
    const haken = within(d).getByRole('checkbox', { name: 'Ortungsgerät' });
    expect(haken).toBeDisabled();
    expect(within(d).getByRole('combobox', { name: 'Ziel' })).not.toHaveAttribute(
      'aria-required',
      'true',
    );
    await userEvent.click(within(d).getByRole('combobox', { name: 'Ziel' }));
    await userEvent.click(await screen.findByTitle('Einheit Sanitätszug 1'));
    await waitFor(() => expect(haken).toBeEnabled());
    await userEvent.click(haken);
    expect(within(d).getByRole('combobox', { name: 'Ziel' })).toHaveAttribute(
      'aria-required',
      'true',
    );
    await userEvent.click(haken);
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toEqual({
      admit: { strength_position: 'mannschaft', function: 'Sanitäter' },
      target: { kind: 'unit', id: 4 },
      is_tracker: false,
    });
  });

  it('bestätigt einen Wartenden ohne Ziel ohne Ziel', async () => {
    const { aufrufe } = stelleBereit();
    rendern(helfer(2, 'unbestaetigt', { target: null }));
    const d = await dialog();
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toEqual({
      admit: { strength_position: 'mannschaft', function: 'Sanitäter' },
      is_tracker: false,
    });
  });

  it('ersetzt nach 409 tracker_taken auf Wunsch und behält die Kraftwahl', async () => {
    const { aufrufe } = stelleBereit({
      helpers: [
        helfer(2, 'unbestaetigt'),
        helfer(5, 'aktiv', { display_name: 'Sam Probe', is_tracker: true }),
      ],
      bestaetigen: (body) =>
        body.replace
          ? undefined
          : HttpResponse.json(
              { error: 'Belegt', reason: 'tracker_taken', holder: 5 },
              { status: 409 },
            ),
    });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    // Das Ziel ist belegt: nicht vorgewählt; die Leitung will es trotzdem.
    await waitFor(() => expect(within(d).getByRole('checkbox')).not.toBeChecked());
    await userEvent.click(within(d).getByRole('checkbox'));
    await bestaetige(d);
    expect(
      await within(d).findByText(
        'Rotkreuz 1/83-1 hat schon ein Ortungsgerät (Sam Probe). Ersetzen?',
      ),
    ).toBeInTheDocument();
    await userEvent.click(within(d).getByRole('button', { name: 'Ersetzen' }));
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe[1]).toEqual({
      admit: { strength_position: 'mannschaft', function: 'Sanitäter' },
      is_tracker: true,
      replace: true,
      expected_target: { kind: 'vehicle', id: 7 },
    });
  });

  it('nennt nach 409 tracker_taken den Halter des gewählten Ziels, nicht des Wunschziels', async () => {
    stelleBereit({
      helpers: [
        helfer(2, 'unbestaetigt'),
        helfer(5, 'aktiv', {
          display_name: 'Jo Halter',
          is_tracker: true,
          target: { kind: 'vehicle', id: 8, name: 'Rotkreuz 1/83-2' },
        }),
      ],
      // Der Halter ist (noch) nicht in der geladenen Liste: der Dialog sucht ihn am Ziel.
      bestaetigen: () =>
        HttpResponse.json(
          { error: 'Belegt', reason: 'tracker_taken', holder: 99 },
          { status: 409 },
        ),
    });
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    await waitFor(() => expect(within(d).getByRole('checkbox')).toBeChecked());
    await userEvent.click(within(d).getByRole('combobox', { name: 'Ziel' }));
    await userEvent.click(await screen.findByTitle('Fahrzeug Rotkreuz 1/83-2'));
    if (!within(d).getByRole('checkbox').matches(':checked')) {
      await userEvent.click(within(d).getByRole('checkbox'));
    }
    await bestaetige(d);
    expect(
      await within(d).findByText(
        'Rotkreuz 1/83-2 hat schon ein Ortungsgerät (Jo Halter). Ersetzen?',
      ),
    ).toBeInTheDocument();
  });

  it('zeigt nach 409 target_changed den neuen Stand und bestätigt ihn erst danach', async () => {
    const neu = helfer(2, 'unbestaetigt', {
      target: { kind: 'vehicle', id: 8, name: 'Rotkreuz 1/83-2' },
    });
    const aufbau: Aufbau = {
      helpers: [helfer(2, 'unbestaetigt')],
      bestaetigen: (body) => {
        if ((body.expected_target as { id: number }).id === 8) return undefined;
        aufbau.helpers = [neu];
        return HttpResponse.json(
          { error: 'Ziel geändert', reason: 'target_changed' },
          { status: 409 },
        );
      },
    };
    const { aufrufe } = stelleBereit(aufbau);
    rendern(helfer(2, 'unbestaetigt'));
    const d = await dialog();
    await bestaetige(d);
    expect(
      await within(d).findByText(
        'Kim Beispiel hat das Ziel geändert: jetzt Fahrzeug Rotkreuz 1/83-2 (vorher Fahrzeug Rotkreuz 1/83-1). Bitte prüfen und erneut bestätigen.',
      ),
    ).toBeInTheDocument();
    expect(within(d).getByRole('checkbox', { name: 'Ortungsgerät für Rotkreuz 1/83-2' }));
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(2));
    expect(aufrufe[1]).toEqual({
      admit: { strength_position: 'mannschaft', function: 'Sanitäter' },
      is_tracker: true,
      expected_target: { kind: 'vehicle', id: 8 },
    });
  });
});

/**
 * Eine neue Kraft fordert am Server das Schreibrecht in Personal und für den Platz am Ziel das in
 * Einheiten bzw. Fahrzeugen (LLH-2525, `helfer.rs` `bestaetigen`). Eine eigene Rolle ohne diese
 * Rechte sah die Wahlen und bekam 403.
 */
describe('HelferBestaetigenDialog — Rechte der neuen Kraft (LLH-2525)', () => {
  const mitRechten = (meine_rechte: string[]) =>
    einsatzFixture({ meine_rechte: ['incident:helpers', ...meine_rechte] });

  it('ohne Schreibrecht in Personal: neue Kraft gesperrt mit Grund, Vorwahl „Keine“', async () => {
    const { aufrufe } = stelleBereit();
    rendern(
      helfer(2, 'unbestaetigt'),
      vi.fn(),
      mitRechten(['module:einheiten:write', 'module:fahrzeuge:write']),
    );
    const d = await dialog();
    const aufnehmen = within(d).getByRole('radio', { name: 'Als Kraft aufnehmen' });
    expect(aufnehmen).toHaveAttribute('aria-disabled', 'true');
    expect(aufnehmen).toHaveAccessibleDescription('ohne Schreibrecht in Personal');
    expect(within(d).getByRole('radio', { name: 'Aus Stammdaten' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(within(d).getByRole('radio', { name: 'Keine' })).toBeChecked();
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).not.toHaveProperty('admit');
  });

  it('ohne Schreibrecht am Ziel Fahrzeug: gesperrt, an einer Einheit wieder frei', async () => {
    const { aufrufe } = stelleBereit();
    rendern(
      helfer(2, 'unbestaetigt'),
      vi.fn(),
      mitRechten(['module:personal:write', 'module:einheiten:write']),
    );
    const d = await dialog();
    const aufnehmen = () => within(d).getByRole('radio', { name: 'Als Kraft aufnehmen' });
    expect(aufnehmen()).toHaveAccessibleDescription('ohne Schreibrecht in Fahrzeuge');
    await userEvent.click(within(d).getByRole('combobox', { name: 'Ziel' }));
    await userEvent.click(await screen.findByTitle('Einheit Sanitätszug 1'));
    // Das gesperrte Segment trägt einen Tooltip: frei ist es ein neues Element.
    await waitFor(() => expect(aufnehmen()).not.toHaveAttribute('aria-disabled'));
    await userEvent.click(aufnehmen());
    await bestaetige(d);
    await waitFor(() => expect(aufrufe).toHaveLength(1));
    expect(aufrufe[0]).toMatchObject({ admit: {}, target: { kind: 'unit', id: 4 } });
  });
});
