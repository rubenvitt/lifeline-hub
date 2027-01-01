import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import type { Auftrag } from '../../api/types';
import { server } from '../../test/server';
import { neuerQueryClient, renderMitProviders, setzeOnline } from '../../test/utils';
import { QuittungProvider } from '../bausteine';
import { SchritteProvider } from '../kraefte/SchritteContext';
import {
  aendere,
  akte,
  fuss,
  gruppen,
  quittung,
  renderSeite,
  resetStand,
  stand,
} from './auftraegeUmgebung';
import { ABGENOMMEN, auftrag, empfaenger, LAEUFT, QUITTIERT, VOLLZOGEN } from './auftragFixture';
import { useAuftragSchritte } from './useAuftragSchritte';

// Was ein Schritt schreibt, was danach dasteht und wie es zurückgeht, an der offenen Akte.

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

const open = async (teil: Partial<Auftrag> = {}) => {
  stand.auftraege = [auftrag(1, teil)];
  renderSeite('auftraege?auftrag=1');
  const a = await akte('Auftrag 1');
  await within(a).findByText('Auftragstext 1');
  await waitFor(() => expect(a.querySelector('.ll-akte-fuss')).not.toBeNull());
  return a;
};
const unten = () => document.querySelector<HTMLElement>('.ll-akte-fuss')!;
const formular = () => screen.getByRole('group', { name: 'Vollzug melden' });
const druecke = async (name: string | RegExp, wo?: HTMLElement) =>
  userEvent.click(await within(wo ?? document.body).findByRole('button', { name }));
/** „Zurücknehmen“ in der Quittung unten. */
const nimmZurueck = () =>
  druecke('Zurücknehmen', document.querySelector<HTMLElement>('.ll-quittung')!);
const VIELE = { empfaenger: [empfaenger(1), empfaenger(2), empfaenger(3)] };

describe('Ein Druck, und zurück', () => {
  it('trägt die Quittung ein und nimmt sie zurück', async () => {
    await open();
    await druecke('Quittung eintragen', unten());
    await waitFor(() => expect(quittung()).toContain('Auftrag 1, Trupp 1 quittiert'));
    await waitFor(() => expect(fuss()).toEqual(['Vollzug melden', 'Bearbeitung beginnen', 'Mehr']));
    await nimmZurueck();
    await waitFor(() => expect(stand.schritte).toEqual(['quittiere 1/1', 'undoQuittung 1/1']));
    await waitFor(() => expect(fuss()[0]).toBe('Quittung eintragen'));
  });

  it('nimmt ab und nimmt es zurück, ohne nachzufragen', async () => {
    const a = await open(VOLLZOGEN);
    await druecke('Abnehmen');
    await waitFor(() => expect(quittung()).toContain('Auftrag 1 abgenommen'));
    await waitFor(() => expect(a).toHaveTextContent(/Abgenommen/));
    expect(within(unten()).queryByRole('button', { name: 'Abnehmen' })).toBeNull();
    await nimmZurueck();
    await waitFor(() => expect(stand.schritte).toEqual(['nimmAb 1', 'undoAbnahme 1']));
    await waitFor(() => expect(fuss()[0]).toBe('Abnehmen'));
  });

  it('meldet den Vollzug mit Text; zurück sagt sie, was mit dem Text ist', async () => {
    const a = await open(LAEUFT);
    await druecke('Vollzug melden');
    await userEvent.type(within(a).getByRole('textbox', { name: 'Vollzugsmeldung' }), 'Deich hält');
    await druecke('Vollzug melden', formular());
    await waitFor(() => expect(stand.schritte).toEqual(['vollziehe 1 Deich hält']));
    await waitFor(() => expect(fuss()[0]).toBe('Abnehmen'));
    await nimmZurueck();
    await waitFor(() =>
      expect(quittung()).toContain('Der Vollzugstext ist weg, der Eintrag im Tagebuch bleibt.'),
    );
    expect(stand.schritte[1]).toBe('undoVollzug 1');
  });

  it('beginnt die Bearbeitung und nimmt sie zurück', async () => {
    const a = await open(LAEUFT);
    await druecke('Bearbeitung beginnen');
    await waitFor(() => expect(a.querySelector('.ll-akte-kopf')).toHaveTextContent('in Arbeit'));
    await nimmZurueck();
    await waitFor(() => expect(stand.schritte).toEqual(['beginne 1', 'undoBeginn 1']));
  });

  it('nimmt ohne Netz nichts zurück und sagt, warum', async () => {
    const a = await open(VOLLZOGEN);
    await druecke('Abnehmen');
    await waitFor(() => expect(quittung()).toContain('Auftrag 1 abgenommen'));
    act(() => setzeOnline(false));
    const taste = await within(a).findByRole('button', { name: 'Zurücknehmen' });
    await waitFor(() => expect(taste).toHaveAccessibleDescription('ohne Netz'));
    await userEvent.click(taste);
    expect(stand.schritte).toEqual(['nimmAb 1']);
  });

  it('bietet nichts mehr an, was jemand anders schon zurückgenommen hat', async () => {
    await open(VOLLZOGEN);
    await druecke('Abnehmen');
    await waitFor(() => expect(quittung()).toContain('Zurücknehmen'));
    aendere(1, () => ({ bearbeitungsstatus: 'vollzogen', abgenommen_at: null }));
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(quittung()).not.toContain('Zurücknehmen'));
    expect(within(unten()).getByRole('button', { name: 'Abnehmen' })).toBeInTheDocument();
  });
});

describe('Gleich nach dem Schritt', () => {
  it('steht nicht der alte Stand da, auch wenn der neue noch lädt', async () => {
    const a = await open(VOLLZOGEN);
    // Der Auftrag verlässt damit die laufenden Listen, und sein Einzelabruf bleibt hängen.
    stand.stoerung = { einzeln: 'nie', offen: 'nie', vollzogen: 'nie' };
    await druecke('Abnehmen');
    await waitFor(() => expect(quittung()).toContain('Auftrag 1 abgenommen'));
    expect(within(a).queryByText(/Abnahme fehlt/)).toBeNull();
    expect(within(a).getByRole('list', { name: 'Verlauf' })).toHaveTextContent('Abgenommen');
  });

  it('steht der Auftrag in seiner neuen Gruppe', async () => {
    await open(LAEUFT);
    stand.stoerung = { offen: 'nie', vollzogen: 'nie' };
    await druecke('Vollzug melden');
    await userEvent.type(screen.getByRole('textbox', { name: 'Vollzugsmeldung' }), 'erledigt');
    await druecke('Vollzug melden', formular());
    await waitFor(() => expect(fuss()[0]).toBe('Abnehmen'));
    act(() => stand.geh('/einsaetze/7/auftraege?frage=abnahme'));
    await waitFor(() => expect(gruppen()).toEqual(['Abnahme fehlt 1: auftrag-1']));
  });
});

describe('Mehrere Quittungen', () => {
  it('trägt alle offenen ein, nacheinander, und nimmt sie zusammen zurück', async () => {
    await open({ empfaenger: [empfaenger(1, QUITTIERT), empfaenger(2), empfaenger(3)] });
    await druecke('Alle quittieren');
    await waitFor(() => expect(quittung()).toContain('Auftrag 1, 2 Quittungen eingetragen'));
    expect(stand.schritte).toEqual(['quittiere 1/2', 'quittiere 1/3']);
    await nimmZurueck();
    await waitFor(() =>
      expect(stand.schritte.slice(2)).toEqual(['undoQuittung 1/2', 'undoQuittung 1/3']),
    );
  });

  it('sagt halb gelungen je Empfänger, was fehlt; der zweite Druck schickt nur die fehlenden', async () => {
    const a = await open(VIELE);
    stand.ablehnung = { 'quittiere 1/2': 'Störung am Funk' };
    await druecke('Alle quittieren');
    const grund = await within(a).findByRole('alert');
    expect(grund).toHaveTextContent(
      'Auftrag 1, 2 von 3 Quittungen eingetragen. Trupp 2: Störung am Funk',
    );
    const an = within(a).getByRole('region', { name: 'Empfänger' });
    await waitFor(() =>
      expect(within(an).getAllByRole('button', { name: /^Quittung eintragen für/ })).toHaveLength(
        1,
      ),
    );
    stand.ablehnung = {};
    stand.schritte = [];
    await druecke('Quittung eintragen', unten());
    await waitFor(() => expect(stand.schritte).toEqual(['quittiere 1/2']));
    await waitFor(() => expect(within(a).queryByRole('alert')).toBeNull());
  });

  it('nimmt nach halbem Gelingen zurück, was gelungen ist', async () => {
    await open(VIELE);
    stand.ablehnung = { 'quittiere 1/2': 'Störung am Funk' };
    await druecke('Alle quittieren');
    await waitFor(() => expect(quittung()).toContain('Auftrag 1, 2 Quittungen eingetragen'));
    stand.schritte = [];
    await nimmZurueck();
    await waitFor(() => expect(stand.schritte).toEqual(['undoQuittung 1/1', 'undoQuittung 1/3']));
  });

  it('nimmt halb zurückgenommen nur noch die übrigen zurück', async () => {
    await open({ empfaenger: [empfaenger(1), empfaenger(2)] });
    await druecke('Alle quittieren');
    await waitFor(() => expect(quittung()).toContain('2 Quittungen eingetragen'));
    stand.ablehnung = { 'undoQuittung 1/2': 'Störung am Server' };
    await nimmZurueck();
    await waitFor(() => expect(quittung()).toContain('Störung am Server'));
    stand.ablehnung = {};
    stand.schritte = [];
    await nimmZurueck();
    await waitFor(() => expect(stand.schritte).toEqual(['undoQuittung 1/2']));
  });

  it('hört auf, wenn der Server nicht antwortet, und sagt, dass es ungewiss ist', async () => {
    const a = await open(VIELE);
    stand.ohneAntwort = 'quittiere';
    await druecke('Alle quittieren');
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      /Trupp 2, Trupp 3: nicht mehr versucht$/,
    );
    expect(stand.schritte).toEqual(['quittiere 1/1']);
  });
});

describe('Jemand anders war schneller', () => {
  it('nennt den Grund des Servers in der Akte und zeigt den neuen Stand', async () => {
    const a = await open(VOLLZOGEN);
    stand.ablehnung = { nimmAb: 'Der Auftrag ist aufgehoben' };
    aendere(1, () => ({ ...ABGENOMMEN, bearbeitungsstatus: 'aufgehoben', aufhebungsgrund: 'x' }));
    await druecke('Abnehmen');
    expect(
      await within(a).findByText(/Auftrag 1 nicht abgenommen: Der Auftrag ist aufgehoben/),
    ).toBeVisible();
    await within(a).findByRole('region', { name: 'Aufgehoben' });
    expect(within(a).getByRole('alert')).toHaveTextContent('Der Auftrag ist aufgehoben');
  });

  it('sagt es, wenn es den Empfänger nicht mehr gibt', async () => {
    const a = await open({ empfaenger: [empfaenger(1), empfaenger(2)] });
    aendere(1, () => ({ empfaenger: [empfaenger(2)] }));
    const an = within(a).getByRole('region', { name: 'Empfänger' });
    await druecke('Quittung eintragen für Trupp 1', an);
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Trupp 1 nicht quittiert: steht nicht mehr am Auftrag',
    );
    await waitFor(() => expect(within(an).queryByText('Trupp 1')).toBeNull());
  });
});

describe('Erinnerung', () => {
  it.each([15, 60])('legt sie in %i Minuten am Auftrag an', async (minuten) => {
    await open(LAEUFT);
    await druecke('Mehr');
    await userEvent.click(
      await screen.findByRole('menuitem', { name: `In ${minuten} Minuten erinnern` }),
    );
    await waitFor(() =>
      expect(stand.schritte).toEqual(['erinnere auftrag 1 Auftrag #1: Auftragstext 1']),
    );
    await waitFor(() => expect(quittung()).toMatch(/Erinnerung an Auftrag 1 um /));
  });
});

it('schreibt in den Einsatz, in dem gedrückt wurde, auch wenn die Seite inzwischen einen anderen zeigt', async () => {
  stand.auftraege = [auftrag(1, VOLLZOGEN)];
  let weiter = () => {};
  const haelt = new Promise<void>((r) => (weiter = r));
  server.use(
    http.post('/api/incidents/7/tasks/1/accept', async () => {
      await haelt;
      return HttpResponse.json(auftrag(1, ABGENOMMEN));
    }),
  );
  const client = neuerQueryClient();
  client.setDefaultOptions({ queries: { gcTime: 60_000 } });
  // Auch im anderen Einsatz trägt ein Auftrag die 1.
  const keys = [7, 8].map((id) => einsatzKeys.auftragEinzeln(id, 1));
  for (const key of keys) client.setQueryData(key, auftrag(1, VOLLZOGEN));
  const schritte: { current?: ReturnType<typeof useAuftragSchritte> } = {};
  function Seite({ einsatzId }: { einsatzId: number }) {
    const jetzt = useAuftragSchritte(einsatzId);
    useEffect(() => void (schritte.current = jetzt));
    return null;
  }
  const rahmen = (einsatzId: number) => (
    <QuittungProvider>
      <SchritteProvider einsatzId={7}>
        <Seite einsatzId={einsatzId} />
      </SchritteProvider>
    </QuittungProvider>
  );
  const { rerender } = renderMitProviders(rahmen(7), { client });
  let fertig: Promise<unknown> = Promise.resolve();
  act(() => void (fertig = schritte.current!.nimmAb(auftrag(1, VOLLZOGEN))));
  rerender(rahmen(8));
  weiter();
  await act(() => fertig);
  expect(keys.map((key) => client.getQueryData<Auftrag>(key)?.bearbeitungsstatus)).toEqual([
    'abgenommen',
    'vollzogen',
  ]);
});
