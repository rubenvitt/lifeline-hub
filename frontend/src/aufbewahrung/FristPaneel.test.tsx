import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import dayjs from 'dayjs';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { meHandler, server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import { alsBackendZeit, alsOrtszeit } from '../anzeige/zeitEingabe';
import { tippeZeit } from '../test/zeitEingabe';
import { bestaetigeVerwerfen } from '../test/verwerfen';
import FristPaneel from './FristPaneel';
import { adminFixture, benutzerFixture } from '../test/fixtures';
import type { BenutzerAnzeige } from '../api/types';
import { rechteFuer } from '../test/rechte';

/**
 * Frist-Paneel: Verlängern ohne Rückfrage, Verkürzen erst nach Rückfrage mit
 * `bestaetigt: true`, Abbrechen sendet nichts, ohne Recht gesperrt mit Grund.
 */

const ME_ADMIN = adminFixture();
const ME_HELFER = benutzerFixture({ id: 2, anzeigename: 'Helfer' });

let gesendet: Record<string, unknown>[];
let antwort: () => Response;

beforeEach(() => {
  gesendet = [];
  antwort = () => HttpResponse.json({ id: 1 });
  server.use(
    http.put('/api/incidents/1/retention-period', async ({ request }) => {
      gesendet.push((await request.json()) as Record<string, unknown>);
      return antwort();
    }),
  );
});

function zeige(
  me: BenutzerAnzeige,
  einsatz: {
    status: 'aktiv' | 'abgeschlossen';
    meine_rolle?: string | null;
    meine_rechte?: string[];
    retention_bis?: string | null;
    org_id?: number;
  },
) {
  server.use(meHandler(me));
  return renderMitProviders(
    <FristPaneel
      einsatzId={1}
      einsatz={
        { meine_rolle: null, meine_rechte: [], retention_bis: null, org_id: 1, ...einsatz } as never
      }
    />,
  );
}

/**
 * Tippt einen Ortszeit-Wert ins Zeitfeld und sendet mit Enter ab (übernimmt den Wert UND
 * übermittelt); ein zusätzlicher Klick träfe den schon schließenden Dialog.
 */
async function fristSetzen(dialog: HTMLElement, ortszeit: string) {
  await tippeZeit(userEvent.setup(), within(dialog).getByRole('textbox'), ortszeit);
}

/** Wire-Wert (UTC) einer Ortszeit „YYYY-MM-DD HH:mm" — derselbe Weg wie das Paneel. */
const wire = (ortszeit: string) => alsBackendZeit(dayjs(ortszeit));

/**
 * Die Rückfrage über ihren Titeltext: in jsdom tragen beide offenen antd-Dialoge dieselbe
 * `aria-labelledby`-Kennung, der Name des zweiten löst auf den Titel des ersten auf.
 */
async function rueckfrageFinden(): Promise<HTMLElement> {
  const titel = await screen.findByText('Aufbewahrungsfrist verkürzen?');
  return titel.closest<HTMLElement>('.ant-modal')!;
}
const rueckfrageOffen = () => screen.queryByText('Aufbewahrungsfrist verkürzen?') != null;

async function dialogOeffnen() {
  await userEvent.click(await screen.findByRole('button', { name: 'Frist ändern' }));
  return screen.findByRole('dialog', { name: 'Aufbewahrungsfrist ändern' });
}

describe('FristPaneel', () => {
  it('zeigt „erst ab Abschluss" am laufenden Einsatz ohne Frist', async () => {
    zeige(ME_ADMIN, { status: 'aktiv' });
    expect(await screen.findByText('erst ab Abschluss')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Frist aufheben' })).toBeNull();
  });

  it('Verlängern sendet ohne Rückfrage', async () => {
    const { client } = zeige(ME_ADMIN, {
      status: 'abgeschlossen',
      retention_bis: '2026-10-01 10:00:00',
    });
    const invalidiert = vi.spyOn(client, 'invalidateQueries');
    const dialog = await dialogOeffnen();
    await fristSetzen(dialog, '2030-01-01 12:00');
    await waitFor(() => expect(gesendet).toHaveLength(1));
    // Der Wert selbst: sonst bliebe der Test grün, wenn das Feld den Wert nie annähme.
    expect(gesendet[0]).toEqual({ retention_bis: wire('2030-01-01 12:00') });
    expect(rueckfrageOffen()).toBe(false);
    const keys = invalidiert.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    for (const k of [['aufbewahrung'], ['einsaetze'], ['einsatz', 1], ['etb', 1]]) {
      expect(keys).toContain(JSON.stringify(k));
    }
  });

  it('Verkürzen fragt zuerst (danger, nennt alt und neu) und sendet dann bestaetigt: true', async () => {
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: '2030-10-01 10:00:00' });
    const dialog = await dialogOeffnen();
    await fristSetzen(dialog, '2029-01-01 12:00');
    const rueckfrage = await rueckfrageFinden();
    expect(gesendet).toHaveLength(0);
    // Volle DTG mit zweistelligem Jahr (LLH-1053, E1).
    expect(rueckfrage).toHaveTextContent('011200okt30');
    expect(rueckfrage).toHaveTextContent('011200jan29');
    const ok = within(rueckfrage).getByRole('button', { name: 'Verkürzen' });
    expect(ok).toHaveClass('ant-btn-dangerous');
    await userEvent.click(ok);
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(gesendet[0]).toEqual({ retention_bis: wire('2029-01-01 12:00'), bestaetigt: true });
  });

  it('erstmaliges Setzen ohne Frist ist eine Verkürzung — Abbrechen sendet nichts', async () => {
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: null });
    const dialog = await dialogOeffnen();
    await fristSetzen(dialog, '2030-01-01 12:00');
    const rueckfrage = await rueckfrageFinden();
    expect(rueckfrage).toHaveTextContent('unbegrenzt');
    await userEvent.click(within(rueckfrage).getByRole('button', { name: 'Abbrechen' }));
    // Die Hülle lässt den Dialog mit Wert stehen, nichts ging hinaus. antd räumt den Knoten erst
    // am Ende der Zoom-Animation ab, jsdom feuert kein `transitionend` — daher `ant-zoom-leave`.
    await waitFor(() => expect(rueckfrage).toHaveClass('ant-zoom-leave'));
    expect(gesendet).toHaveLength(0);
    // Das Feld zeigt die getippte Frist als DTG (Anzeigezone = Gerätezone).
    expect(within(dialog).getByRole('textbox')).toHaveValue('011200jan30');
  });

  it('Aufheben geht ohne Rückfrage mit null hinaus', async () => {
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: '2030-10-01 10:00:00' });
    await userEvent.click(await screen.findByRole('button', { name: 'Frist aufheben' }));
    await waitFor(() => expect(gesendet).toEqual([{ retention_bis: null }]));
  });

  it('der Schalter „unbegrenzt“ im Dialog hebt die Frist ohne Rückfrage auf (LFH-756)', async () => {
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: '2030-10-01 10:00:00' });
    const dialog = await dialogOeffnen();
    await userEvent.click(within(dialog).getByRole('switch', { name: 'Unbegrenzt aufbewahren' }));
    // Ohne Zeitpunkt gibt es nichts zu wählen — das Feld ist gesperrt, die Pflicht entfällt.
    expect(within(dialog).getByRole('textbox')).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Frist aufheben' }));
    await waitFor(() => expect(gesendet).toEqual([{ retention_bis: null }]));
    expect(rueckfrageOffen()).toBe(false);
  });

  it('„unbegrenzt“ verlangt keinen Zeitpunkt — auch bei leerem Feld geht null hinaus', async () => {
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: null });
    const dialog = await dialogOeffnen();
    expect(within(dialog).getByRole('textbox')).toHaveValue('');
    await userEvent.click(within(dialog).getByRole('switch', { name: 'Unbegrenzt aufbewahren' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Frist aufheben' }));
    await waitFor(() => expect(gesendet).toEqual([{ retention_bis: null }]));
  });

  it('der Schalter steht beim Öffnen aus, auch ohne bestehende Frist', async () => {
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: null });
    const dialog = await dialogOeffnen();
    expect(
      within(dialog).getByRole('switch', { name: 'Unbegrenzt aufbewahren' }),
    ).not.toBeChecked();
    expect(within(dialog).getByRole('textbox')).toBeEnabled();
  });

  it('ein abgebrochenes „unbegrenzt“ steht beim nächsten Öffnen nicht mehr', async () => {
    // Die Formularinstanz lebt im Hook und überdauert das Schließen des Dialogs.
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: '2030-10-01 10:00:00' });
    let dialog = await dialogOeffnen();
    await userEvent.click(within(dialog).getByRole('switch', { name: 'Unbegrenzt aufbewahren' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    // Geänderte Eingaben gehen erst nach der Rückfrage verloren (LLH-1755).
    await bestaetigeVerwerfen();
    dialog = await dialogOeffnen();
    await waitFor(() =>
      expect(
        within(dialog).getByRole('switch', { name: 'Unbegrenzt aufbewahren' }),
      ).not.toBeChecked(),
    );
    expect(gesendet).toHaveLength(0);
  });

  it('ein Fehler steht am Paneel, nicht im Toast', async () => {
    antwort = () => HttpResponse.json({ error: 'Einsatz ist geschwärzt' }, { status: 409 });
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: '2030-10-01 10:00:00' });
    await userEvent.click(await screen.findByRole('button', { name: 'Frist aufheben' }));
    const text = await screen.findByText('Einsatz ist geschwärzt');
    expect(text.closest('.ant-message')).toBeNull();
    expect(screen.getByText('Nicht gespeichert')).toBeInTheDocument();
  });

  it('Einsatzleitung darf, auch am abgeschlossenen Einsatz', async () => {
    zeige(ME_HELFER, {
      status: 'abgeschlossen',
      meine_rolle: 'einsatzleitung',
      meine_rechte: rechteFuer('einsatzleitung'),
      retention_bis: '2030-10-01 10:00:00',
    });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Frist ändern' })).toBeEnabled());
  });

  it('ohne Recht: Knöpfe gesperrt sichtbar, Hinweis nennt den Grund', async () => {
    zeige(ME_HELFER, {
      status: 'abgeschlossen',
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
      retention_bis: '2030-10-01 10:00:00',
    });
    expect(await screen.findByText('ohne Recht „Fristen“')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Frist ändern' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Frist aufheben' })).toBeDisabled();
  });

  it('Admin einer fremden Org: Knöpfe gesperrt, Hinweis nennt den Grund (LFH-753)', async () => {
    zeige(ME_ADMIN, {
      status: 'abgeschlossen',
      meine_rolle: null,
      meine_rechte: [],
      retention_bis: '2030-10-01 10:00:00',
      org_id: 2,
    });
    expect(await screen.findByText('ohne Recht „Fristen“')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Frist ändern' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Frist aufheben' })).toBeDisabled();
  });

  it('befüllt den Dialog bei jedem Öffnen mit der AKTUELLEN Frist', async () => {
    // Die Formularinstanz lebt im Hook; überlebte `initialValues` einer früheren Öffnung, nähme
    // ein Absenden eine bestätigte Verkürzung still zurück.
    server.use(meHandler(ME_ADMIN));
    const einsatz = (retention_bis: string) =>
      ({
        status: 'abgeschlossen',
        meine_rolle: null,
        meine_rechte: [],
        retention_bis,
        org_id: 1,
      }) as never;
    const { rerender } = renderMitProviders(
      <FristPaneel einsatzId={1} einsatz={einsatz('2030-10-01 10:00:00')} />,
    );
    let dialog = await dialogOeffnen();
    const erster = (within(dialog).getByRole('textbox') as HTMLInputElement).value;
    expect(erster).not.toBe('');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    rerender(<FristPaneel einsatzId={1} einsatz={einsatz('2029-01-01 10:00:00')} />);
    dialog = await dialogOeffnen();
    // Als DTG in der Gerätezone; der 01.01.2029 10:00 UTC bleibt in jeder üblichen Zone ein Januar.
    await waitFor(() =>
      expect(within(dialog).getByRole('textbox')).toHaveValue(
        `${alsOrtszeit('2029-01-01 10:00:00')!.format('DDHHmm')}jan29`,
      ),
    );
  });

  it('dieselbe Minute wie die bestehende Frist ist keine Verkürzung (Sekundenrest)', async () => {
    // Beim Abschluss entsteht die Frist aus abgeschlossen_at + Dauer und trägt Sekunden; der
    // Feld zeigt nur Minuten. Die angezeigte Minute erneut einzugeben ist KEINE Verkürzung.
    const basis = '2030-10-01 10:00:17';
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: basis });
    const dialog = await dialogOeffnen();
    await fristSetzen(dialog, alsOrtszeit(basis)!.format('YYYY-MM-DD HH:mm'));
    await waitFor(() => expect(gesendet).toHaveLength(1));
    expect(rueckfrageOffen()).toBe(false);
    // Unverändert heißt: der gespeicherte Wert geht sekundengenau zurück, ohne Bestätigung —
    // der Server antwortet dann ohne Schreibvorgang und ohne ETB-Eintrag.
    expect(gesendet[0]).toEqual({ retention_bis: basis });
  });

  it('ein Zeitpunkt in der Vergangenheit nennt in der Rückfrage die sofortige Sperre', async () => {
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: '2030-10-01 10:00:00' });
    const dialog = await dialogOeffnen();
    await fristSetzen(dialog, '2020-01-01 12:00');
    const rueckfrage = await rueckfrageFinden();
    expect(rueckfrage).toHaveTextContent(/sofort/);
    expect(rueckfrage).toHaveTextContent(/auch für die eigene Rolle/);
    expect(gesendet).toHaveLength(0);
  });

  it('ein Zeitpunkt in der Zukunft nennt keine sofortige Sperre', async () => {
    zeige(ME_ADMIN, { status: 'abgeschlossen', retention_bis: '2030-10-01 10:00:00' });
    const dialog = await dialogOeffnen();
    await fristSetzen(dialog, '2029-01-01 12:00');
    const rueckfrage = await rueckfrageFinden();
    expect(rueckfrage).not.toHaveTextContent(/sofort/);
  });
});
