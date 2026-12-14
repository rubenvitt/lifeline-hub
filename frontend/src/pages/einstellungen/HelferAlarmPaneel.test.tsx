import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import type { AlarmEmpfaengerAnzeige, HelferAlarmAnzeige } from '../../api/types';
import HelferAlarmPaneel from './HelferAlarmPaneel';

/** Paneel „Helfer-Alarm“ (LLH-2567): Rückmeldungen, Beenden, Dialog „Helfer alarmieren“. */

const empfaenger = (teil: Partial<AlarmEmpfaengerAnzeige>): AlarmEmpfaengerAnzeige => ({
  id: 1,
  device_id: 1,
  name: 'A',
  removed: false,
  reachable: true,
  handed_over_at: null,
  delivered_at: null,
  seen_at: null,
  response: null,
  minutes: null,
  responded_at: null,
  joined: false,
  ...teil,
});

const ALARM: HelferAlarmAnzeige = {
  id: 11,
  text: 'Treffpunkt Wache',
  triggered_at: '2026-12-10 10:00:00',
  triggered_by: 'Ruth Leitung',
  ended_at: null,
  groups: ['Sanität', 'Technik'],
  recipients: [
    empfaenger({ id: 1, device_id: 1, name: 'Kim', response: 'coming', joined: true }),
    empfaenger({ id: 2, device_id: 2, name: 'Jo', reachable: false }),
    empfaenger({ id: 3, device_id: 3, name: 'Alex', response: 'not_coming', joined: true }),
    empfaenger({ id: 4, device_id: 4, name: 'Sam', delivered_at: '2026-12-10 10:00:02' }),
  ],
};

function aufbau(alarme: HelferAlarmAnzeige[] = [ALARM]) {
  const aufrufe: string[] = [];
  server.use(
    http.get('/api/incidents/1/helper-alarms', () => HttpResponse.json(alarme)),
    http.post('/api/incidents/1/helper-alarms/:id/end', ({ params }) => {
      aufrufe.push(`end ${params.id}`);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('/api/incidents/1/helper-alarms/reachability', () =>
      HttpResponse.json([
        { group_id: 7, name: 'Sanität', devices: 4, reachable: 3 },
        { group_id: 8, name: 'Technik', devices: 2, reachable: 0 },
      ]),
    ),
    http.post('/api/incidents/1/helper-alarms', async ({ request }) => {
      aufrufe.push(`alarm ${JSON.stringify(await request.json())}`);
      return HttpResponse.json({ id: 12, devices: 2, reachable: 0 }, { status: 201 });
    }),
  );
  return aufrufe;
}

function zeileVon(name: string): HTMLElement {
  return screen.getByText(name).closest('li') as HTMLElement;
}

describe('HelferAlarmPaneel', () => {
  it('zählt die Rückmeldungen und nennt ein Gerät ohne Verbindung „nicht erreichbar“', async () => {
    aufbau();
    renderMitProviders(<HelferAlarmPaneel einsatzId={1} darf spiegel={false} />);
    await screen.findByText('Kim');
    const zaehlung = screen.getByLabelText('Rückmeldungen');
    expect(zaehlung).toHaveTextContent('1 kommen');
    expect(zaehlung).toHaveTextContent('1 kommen nicht');
    expect(zaehlung).toHaveTextContent('1 ohne Antwort');
    expect(zaehlung).toHaveTextContent('1 nicht erreichbar');
    expect(within(zeileVon('Jo')).getByText('nicht erreichbar')).toBeInTheDocument();
    expect(screen.queryByText(/alarmiert$/)).toBeNull();
    expect(within(zeileVon('Sam')).getByText('zugestellt')).toBeInTheDocument();
    expect(within(zeileVon('Alex')).getByText('Widerspruch: noch angemeldet')).toBeInTheDocument();
    expect(within(zeileVon('Kim')).queryByText(/Widerspruch/)).toBeNull();
    // Wer kommt, steht oben; wer nicht kommt, unten.
    const namen = screen.getAllByText(/^(Kim|Jo|Alex|Sam)$/).map((e) => e.textContent);
    expect(namen).toEqual(['Kim', 'Sam', 'Jo', 'Alex']);
  });

  it('Beenden fragt zurück und ruft erst dann end', async () => {
    const aufrufe = aufbau();
    renderMitProviders(<HelferAlarmPaneel einsatzId={1} darf spiegel={false} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Beenden …' }));
    expect(aufrufe).toEqual([]);
    await userEvent.click(await screen.findByRole('button', { name: 'Beenden' }));
    await waitFor(() => expect(aufrufe).toEqual(['end 11']));
  });

  it('ohne Recht kein Auslösen und kein Beenden; am Spiegel der Hinweis', async () => {
    aufbau();
    renderMitProviders(<HelferAlarmPaneel einsatzId={1} darf={false} spiegel />);
    await screen.findByText('Kim');
    expect(screen.queryByRole('button', { name: 'Helfer alarmieren …' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Beenden …' })).toBeNull();
    expect(screen.getByText('alarmiert die führende Instanz')).toBeInTheDocument();
  });

  it('ein beendeter Alarm zeigt seine Empfänger erst auf Wunsch', async () => {
    aufbau([{ ...ALARM, ended_at: '2026-12-10 11:00:00' }]);
    renderMitProviders(<HelferAlarmPaneel einsatzId={1} darf spiegel={false} />);
    await screen.findByText('Alarm beendet');
    expect(screen.queryByText('Kim')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Empfänger zeigen' }));
    expect(screen.getByText('Kim')).toBeInTheDocument();
  });

  it('Dialog: je Gruppe „n von m erreichbar“, Warnung bei 0, löst mit Text aus', async () => {
    const aufrufe = aufbau([]);
    renderMitProviders(<HelferAlarmPaneel einsatzId={1} darf spiegel={false} />);
    await screen.findByText('Noch kein Alarm in diesem Einsatz.');
    await userEvent.click(screen.getByRole('button', { name: 'Helfer alarmieren …' }));
    const dialog = await screen.findByRole('dialog', { name: 'Helfer alarmieren' });
    const technik = await within(dialog).findByRole('checkbox', { name: /Technik/ });
    expect(within(dialog).getByText('Sanität').closest('label')).toHaveTextContent(
      '3 von 4 erreichbar',
    );
    const ausloesen = within(dialog).getByRole('button', { name: 'Alarm auslösen' });
    expect(ausloesen).toBeDisabled();
    await userEvent.click(technik);
    expect(within(dialog).getByText('Kein Gerät erreichbar')).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText('Text zum Alarm'), 'Halle 2');
    await userEvent.click(ausloesen);
    await waitFor(() => expect(aufrufe).toEqual(['alarm {"group_ids":[8],"text":"Halle 2"}']));
  });
});

describe('HelferAlarmPaneel · Zeile', () => {
  it('ein entferntes Gerät bleibt mit Namen und Antwort, mit Marke „entfernt“ (LLH-2573)', async () => {
    aufbau([
      {
        ...ALARM,
        recipients: [
          empfaenger({ id: 5, device_id: null, removed: true, name: 'Kim', response: 'coming' }),
          empfaenger({ id: 6, device_id: 2, name: 'Jo' }),
        ],
      },
    ]);
    renderMitProviders(<HelferAlarmPaneel einsatzId={1} darf spiegel={false} />);
    await screen.findByText('Kim');
    expect(within(zeileVon('Kim')).getByText('entfernt')).toBeInTheDocument();
    expect(within(zeileVon('Jo')).queryByText('entfernt')).toBeNull();
    expect(screen.getByLabelText('Rückmeldungen')).toHaveTextContent('1 kommen');
  });

  it('wer antwortete, zeigt keinen Zustellweg; nicht erreichbar heißt nicht „ohne Antwort“', async () => {
    aufbau();
    renderMitProviders(<HelferAlarmPaneel einsatzId={1} darf spiegel={false} />);
    await screen.findByText('Kim');
    expect(within(zeileVon('Kim')).queryByText('wird gesendet')).toBeNull();
    expect(within(zeileVon('Jo')).queryByText('ohne Antwort')).toBeNull();
    expect(within(zeileVon('Sam')).getByText('ohne Antwort')).toBeInTheDocument();
  });
});
