import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Form } from 'antd';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { merkeServerzeit, serveruhrVergessenFuerTests } from '../offline/serveruhr';
import { AnzeigeKonventionenProvider } from '../anzeige/AnzeigeKonventionenContext';
import { mitProzessZone } from '../test/prozessZone';
import { setzeZeit, tippeZeit } from '../test/zeitEingabe';
import { VermisstSeitFeld } from './LagedatenFelder';

/**
 * LFH-692 (Spec `zeiteingabe`): „vermisst seit“ hält im Formular den Wire-String; das Feld zeigt
 * und liest die Anzeigezone. Browser auf UTC, Organisation auf Europe/Berlin.
 */
describe('VermisstSeitFeld — Anzeigezone (LFH-692)', () => {
  mitProzessZone('UTC');

  function zeige(onFinish = vi.fn()) {
    render(
      <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
        <Form onFinish={onFinish} initialValues={{ vermisst_seit: '2026-09-24 10:00:00' }}>
          <VermisstSeitFeld />
          <button type="submit">ok</button>
        </Form>
      </AnzeigeKonventionenProvider>,
    );
    return onFinish;
  }

  it('zeigt die Berliner Uhrzeit, und Speichern ohne Änderung lässt den Wire-String gleich', async () => {
    const onFinish = zeige();
    expect(screen.getByRole('textbox', { name: 'vermisst seit' })).toHaveValue('241200sep26');
    fireEvent.click(screen.getByRole('button', { name: 'ok' }));
    await waitFor(() => expect(onFinish).toHaveBeenCalled());
    expect(onFinish.mock.calls[0][0]).toEqual({ vermisst_seit: '2026-09-24 10:00:00' });
  });

  it('eine eingegebene 08:30 Berliner Zeit wird 06:30 UTC', async () => {
    const onFinish = zeige();
    const feld = screen.getByRole('textbox', { name: 'vermisst seit' });
    await tippeZeit(userEvent.setup(), feld, '24.09.2026 08:30');
    fireEvent.click(screen.getByRole('button', { name: 'ok' }));
    await waitFor(() => expect(onFinish).toHaveBeenCalled());
    expect(onFinish.mock.calls[0][0]).toEqual({ vermisst_seit: '2026-09-24 06:30:00' });
  });
});

/** LFH-895: Die Zukunftsprüfung misst an der Serveruhr, an der auch „Jetzt“ misst. */
describe('VermisstSeitFeld — nachgehendes Gerät (LFH-895)', () => {
  afterEach(() => {
    vi.useRealTimers();
    serveruhrVergessenFuerTests();
  });

  it('die Serverzeit gilt nicht als Zukunft, auch wenn die Geräteuhr 10 min nachgeht', async () => {
    const server = Date.parse('2026-09-24T10:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(server - 10 * 60_000);
    serveruhrVergessenFuerTests();
    merkeServerzeit(new Response(null, { headers: { Date: new Date(server).toUTCString() } }));
    const onFinish = vi.fn();
    render(
      <Form onFinish={onFinish} initialValues={{ vermisst_seit: '2026-09-24 10:00:00' }}>
        <VermisstSeitFeld />
        <button type="submit">ok</button>
      </Form>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'ok' }));
    await waitFor(() => expect(onFinish).toHaveBeenCalled());
  });

  it('eine Uhrzeit knapp voraus ist heute und trifft die Sperre, ohne zweiten Hinweis am Feld (LLH-2426)', async () => {
    // Serveruhr 12:00 Berlin. „1210“ fiel früher still auf gestern und ging durch.
    const server = Date.parse('2026-09-24T10:00:00Z');
    vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true });
    vi.setSystemTime(server);
    serveruhrVergessenFuerTests();
    merkeServerzeit(new Response(null, { headers: { Date: new Date(server).toUTCString() } }));
    const onFinish = vi.fn();
    render(
      <AnzeigeKonventionenProvider konventionen={{ zeitzone: 'Europe/Berlin' }}>
        <Form onFinish={onFinish} initialValues={{ vermisst_seit: '2026-09-24 08:00:00' }}>
          <VermisstSeitFeld />
          <button type="submit">ok</button>
        </Form>
      </AnzeigeKonventionenProvider>,
    );
    setzeZeit(screen.getByRole('textbox', { name: 'vermisst seit' }), '1210');
    expect(screen.getByRole('textbox', { name: 'vermisst seit' })).toHaveValue('241210sep26');
    expect(await screen.findByText('Liegt in der Zukunft')).toBeInTheDocument();
    // Die Sperre nennt die Zukunft; das Feld nennt sie am geltenden Wert nicht noch einmal.
    expect(screen.queryByText('in 10 min')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ok' }));
    await waitFor(() =>
      expect(screen.getAllByText('Liegt in der Zukunft').length).toBeGreaterThan(0),
    );
    expect(onFinish).not.toHaveBeenCalled();
  });
});
