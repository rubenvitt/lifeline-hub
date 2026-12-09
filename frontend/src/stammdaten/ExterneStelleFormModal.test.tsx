import { http, HttpResponse } from 'msw';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { useState } from 'react';
import { server } from '../test/server';
import { renderMitProviders } from '../test/utils';
import type { ExterneStelle } from '../api/types';
import { EXTERNE_STELLE_BEZEICHNUNG_MAX, EXTERNE_STELLE_KURZ_MAX } from '../api/eingabegrenzen';
import ExterneStelleFormModal from './ExterneStelleFormModal';

/** LFH-1194, design.md D10: Maske einer externen Stelle auf `ErfassungsModal`. */

const ils: ExterneStelle = {
  id: 4,
  bezeichnung: 'ILS Musterkreis',
  art: 'leitstelle',
  aktiv: true,
  zustaendig: true,
};

function Harness({
  bestand,
  zustaendigVomHub,
}: {
  bestand?: ExterneStelle | null;
  zustaendigVomHub?: boolean;
}) {
  const [offen, setOffen] = useState(true);
  return (
    <ExterneStelleFormModal
      offen={offen}
      stelle={bestand ?? null}
      zustaendigVomHub={zustaendigVomHub}
      onClose={() => setOffen(false)}
    />
  );
}

async function artWaehlen(nutzer: ReturnType<typeof userEvent.setup>, label: string) {
  await nutzer.click(screen.getByLabelText('Art'));
  await nutzer.click(await screen.findByTitle(label));
}

describe('ExterneStelleFormModal', () => {
  it('Absende-Knopf im Formular, keine antd-Fusszeile, Fokus im ersten Feld', async () => {
    renderMitProviders(<Harness />);
    const knopf = await screen.findByRole('button', { name: 'Anlegen' });
    expect(document.querySelector('.ant-modal-footer')).toBeNull();
    expect(knopf.closest('form')).not.toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText('Bezeichnung')));
  });

  it('Feldbudget: Bezeichnung und Art offen, Rufnummer und Funkrufname zugeklappt', async () => {
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);
    expect(await screen.findByLabelText('Bezeichnung')).toHaveAttribute(
      'maxlength',
      String(EXTERNE_STELLE_BEZEICHNUNG_MAX),
    );
    expect(screen.queryByLabelText('Rufnummer')).toBeNull();
    expect(screen.queryByLabelText('Funkrufname')).toBeNull();
    // Gegenprobe: Aufklappen → die beiden Felder erscheinen.
    await nutzer.click(screen.getByRole('button', { name: /Rufnummer und Funkrufname/ }));
    expect(await screen.findByLabelText('Rufnummer')).toHaveAttribute(
      'maxlength',
      String(EXTERNE_STELLE_KURZ_MAX),
    );
    expect(screen.getByLabelText('Funkrufname')).toBeInTheDocument();
  });

  it('„Zuständige Leitstelle“ nur bei Art Leitstelle, angelegt mit Markierung', async () => {
    let body: unknown = null;
    server.use(
      http.post('/api/external-agencies', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...ils, id: 9 });
      }),
    );
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);
    await nutzer.type(await screen.findByLabelText('Bezeichnung'), 'ILS Nord');
    expect(screen.queryByLabelText('Zuständige Leitstelle')).toBeNull();
    await artWaehlen(nutzer, 'Polizei');
    expect(screen.queryByLabelText('Zuständige Leitstelle')).toBeNull();
    await artWaehlen(nutzer, 'Leitstelle');
    await nutzer.click(await screen.findByLabelText('Zuständige Leitstelle'));

    await nutzer.click(screen.getByRole('button', { name: 'Anlegen' }));
    await waitFor(() =>
      expect(body).toEqual({ bezeichnung: 'ILS Nord', art: 'leitstelle', zustaendig: true }),
    );
  });

  it('kommt die zuständige Leitstelle vom Hub, ist die Markierung gesperrt (kjezbk06 D4)', async () => {
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness zustaendigVomHub />);
    await nutzer.type(await screen.findByLabelText('Bezeichnung'), 'ILS ELW');
    await artWaehlen(nutzer, 'Leitstelle');
    expect(await screen.findByLabelText('Zuständige Leitstelle')).toBeDisabled();
    expect(
      screen.getByText('Die zuständige Leitstelle kommt vom Hub und wird dort gepflegt.'),
    ).toBeInTheDocument();
  });

  it('Bearbeiten sendet nur Geändertes; unverändert geht keine Anfrage hinaus', async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch('/api/external-agencies/4', async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json(ils);
      }),
    );
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness bestand={ils} />);
    expect(await screen.findByLabelText('Bezeichnung')).toHaveValue('ILS Musterkreis');
    expect(screen.getByLabelText('Zuständige Leitstelle')).toBeChecked();
    await nutzer.click(screen.getByRole('button', { name: 'Speichern' }));
    // Geschlossen heißt: die Hülle hat zurückgesetzt.
    await waitFor(() => expect(screen.getByLabelText('Bezeichnung')).toHaveValue(''));
    expect(bodies).toEqual([]);
  });

  /**
   * Review LFH-1194: Stand das Modal offen, während ein anderer Schirm die Markierung auf eine
   * andere Leitstelle legte, darf eine bloße Rufnummernänderung sie nicht zurückholen.
   */
  it('eine Rufnummernänderung trägt die Markierung „zuständig“ nicht mit', async () => {
    let body: unknown = null;
    server.use(
      http.patch('/api/external-agencies/4', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(ils);
      }),
    );
    const nutzer = userEvent.setup();
    renderMitProviders(
      <Harness bestand={{ ...ils, rufnummer: '112', funkrufname: 'Leitstelle' }} />,
    );
    const ruf = await screen.findByLabelText('Rufnummer');
    expect(ruf).toHaveValue('112');
    await nutzer.clear(ruf);
    await nutzer.type(ruf, '0800 1');
    await nutzer.clear(screen.getByLabelText('Funkrufname'));
    await nutzer.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(body).toEqual({ rufnummer: '0800 1', funkrufname: null }));
  });

  it('Artwechsel weg von Leitstelle nimmt die Markierung mit', async () => {
    let body: unknown = null;
    server.use(
      http.patch('/api/external-agencies/4', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(ils);
      }),
    );
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness bestand={ils} />);
    await screen.findByLabelText('Zuständige Leitstelle');
    await artWaehlen(nutzer, 'Behörde');
    expect(screen.queryByLabelText('Zuständige Leitstelle')).toBeNull();
    await nutzer.click(screen.getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(body).toEqual({ art: 'behoerde', zustaendig: false }));
  });

  it('nennt eine Ablehnung (409) im Dialog', async () => {
    server.use(
      http.post('/api/external-agencies', () =>
        HttpResponse.json(
          { error: 'Eine externe Stelle mit dieser Bezeichnung gibt es schon' },
          { status: 409 },
        ),
      ),
    );
    const nutzer = userEvent.setup();
    renderMitProviders(<Harness />);
    const dialog = await screen.findByRole('dialog');
    await nutzer.type(within(dialog).getByLabelText('Bezeichnung'), 'Polizei');
    await artWaehlen(nutzer, 'Polizei');
    await nutzer.click(within(dialog).getByRole('button', { name: 'Anlegen' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('gibt es schon');
    expect(within(dialog).getByLabelText('Bezeichnung')).toHaveValue('Polizei');
  });
  describe('Krankenhaus (LLH-2551)', () => {
    it('Fachrichtungen und Ort nur bei Art Krankenhaus, angelegt mit beiden', async () => {
      let body: unknown = null;
      server.use(
        http.post('/api/external-agencies', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ ...ils, id: 9 });
        }),
      );
      const nutzer = userEvent.setup();
      renderMitProviders(<Harness />);
      await nutzer.type(await screen.findByLabelText('Bezeichnung'), 'Klinikum Nord');
      expect(screen.queryByLabelText('Fachrichtungen')).toBeNull();
      expect(screen.queryByLabelText('Ort')).toBeNull();
      await artWaehlen(nutzer, 'Krankenhaus');
      await nutzer.click(await screen.findByLabelText('Fachrichtungen'));
      await nutzer.click(await screen.findByTitle('Kinder'));
      await nutzer.click(await screen.findByTitle('Unfallchirurgie'));
      await nutzer.keyboard('{Escape}');
      expect(screen.getByLabelText('Ort')).toHaveAttribute(
        'maxlength',
        String(EXTERNE_STELLE_KURZ_MAX),
      );
      await nutzer.type(screen.getByLabelText('Ort'), ' Nordstadt ');

      await nutzer.click(screen.getByRole('button', { name: 'Anlegen' }));
      await waitFor(() =>
        expect(body).toEqual({
          bezeichnung: 'Klinikum Nord',
          art: 'krankenhaus',
          zustaendig: false,
          fachrichtungen: ['kinder', 'unfallchirurgie'],
          ort: 'Nordstadt',
        }),
      );
    });

    const klinikum: ExterneStelle = {
      id: 7,
      bezeichnung: 'Klinikum Nord',
      art: 'krankenhaus',
      aktiv: true,
      zustaendig: false,
      fachrichtungen: ['innere', 'neuro'],
      ort: 'Nordstadt',
    };

    it('Bearbeiten: eine andere Folge derselben Fachrichtungen ist keine Änderung', async () => {
      const bodies: unknown[] = [];
      server.use(
        http.patch('/api/external-agencies/7', async ({ request }) => {
          bodies.push(await request.json());
          return HttpResponse.json(klinikum);
        }),
      );
      const nutzer = userEvent.setup();
      renderMitProviders(
        <Harness bestand={{ ...klinikum, fachrichtungen: ['neuro', 'innere'] }} />,
      );
      expect(await screen.findByLabelText('Ort')).toHaveValue('Nordstadt');
      await nutzer.clear(screen.getByLabelText('Ort'));
      await nutzer.click(screen.getByRole('button', { name: 'Speichern' }));
      await waitFor(() => expect(bodies).toEqual([{ ort: null }]));
    });

    it('Artwechsel weg vom Krankenhaus leert Fachrichtungen und Ort', async () => {
      let body: unknown = null;
      server.use(
        http.patch('/api/external-agencies/7', async ({ request }) => {
          body = await request.json();
          return HttpResponse.json(klinikum);
        }),
      );
      const nutzer = userEvent.setup();
      renderMitProviders(<Harness bestand={klinikum} />);
      await screen.findByLabelText('Fachrichtungen');
      await artWaehlen(nutzer, 'Sonstige');
      expect(screen.queryByLabelText('Fachrichtungen')).toBeNull();
      await nutzer.click(screen.getByRole('button', { name: 'Speichern' }));
      await waitFor(() => expect(body).toEqual({ art: 'sonstige', fachrichtungen: [], ort: null }));
    });
  });
});
