import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EinsatzAnzeige, NeueMeldung } from '../../api/types';
import { queueLeerenFuerTests, schreibaktionEinreihen } from '../../offline/queue';
import { benutzerFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { setzeOnline } from '../../test/utils';
import { meldung } from './meldungFixture';
import { akte, gruppen, lageVon, ort, renderSeite, resetStand, stand } from './meldungenUmgebung';

beforeEach(async () => {
  localStorage.clear();
  await queueLeerenFuerTests();
  resetStand();
});
afterEach(() => setzeOnline(true));

const taste = (name: string) => screen.findByRole('button', { name });
const formular = (name = 'Meldung erfassen') => akte(name);
const keinFormular = () =>
  expect(screen.queryByRole('complementary', { name: /erfassen/ })).toBeNull();
const tippe = async (inhalt: string, absender = 'Florian 1') => {
  await userEvent.type(await screen.findByRole('textbox', { name: 'Inhalt / Wortlaut' }), inhalt);
  await userEvent.type(screen.getByRole('combobox', { name: 'Absender' }), absender);
};
const erfasse = () => userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
const gesendet = () =>
  stand.schritte
    .filter((s) => s.startsWith('erfasse '))
    .map((s) => JSON.parse(s.slice('erfasse '.length)) as NeueMeldung);
const nurLesen = () => {
  stand.einsatz = {
    ...stand.einsatz,
    meine_rolle: 'beobachter',
    meine_rechte: rechteFuer('beobachter'),
  } as EinsatzAnzeige;
};

describe('Öffnen', () => {
  it('steht im Platz der Akte, mit einer Adresse, und geht zur Liste zurück', async () => {
    renderSeite('meldungen?frage=neu');
    await userEvent.click(await taste('Meldung erfassen'));
    expect(ort()).toBe('meldungen?frage=neu&erfassen=meldung');
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Schließen' }));
    expect(ort()).toBe('meldungen?frage=neu');
    keinFormular();
  });

  it('ersetzt eine offene Meldung; zurück führt zur Liste', async () => {
    renderSeite('meldungen?meldung=1');
    await akte('Trupp 1');
    await userEvent.click(await taste('Meldung erfassen'));
    await formular();
    expect(screen.queryByRole('complementary', { name: 'Trupp 1' })).toBeNull();
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Schließen' }));
    expect(ort()).toBe('meldungen');
  });

  it('behält Getipptes über „zurück“ und über eine andere Akte hinweg', async () => {
    renderSeite();
    await userEvent.click(await taste('Meldung erfassen'));
    await tippe('Deich hält');
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Schließen' }));
    await userEvent.click(await screen.findByRole('button', { name: /Trupp 1/ }));
    await akte('Trupp 1');
    await userEvent.click(await taste('Meldung erfassen'));
    expect(await screen.findByRole('textbox', { name: 'Inhalt / Wortlaut' })).toHaveValue(
      'Deich hält',
    );
  });

  it('behält Getipptes, wenn jemand die Frage, die Eingrenzung oder die Sicht wechselt', async () => {
    renderSeite('meldungen?erfassen=meldung');
    await tippe('Deich hält');
    const steht = () =>
      waitFor(() =>
        expect(screen.getByRole('textbox', { name: 'Inhalt / Wortlaut' })).toHaveValue(
          'Deich hält',
        ),
      );
    await userEvent.click(screen.getByRole('button', { name: /^neu/i }));
    await waitFor(() => expect(ort()).toBe('meldungen?erfassen=meldung&frage=neu'));
    await steht();
    await userEvent.click(screen.getByRole('button', { name: /^lage\b/i }));
    await waitFor(() => expect(ort()).toBe('lagemeldungen?erfassen=meldung'));
    await steht();
    act(() => stand.geh('/einsaetze/7/meldungen?richtung=intern'));
    await waitFor(keinFormular);
    act(() => stand.geh('/einsaetze/7/meldungen?frage=neu&erfassen=meldung'));
    await steht();
  });

  it('ist ohne Recht gesperrt, mit Grund', async () => {
    nurLesen();
    renderSeite();
    await waitFor(async () =>
      expect(await taste('Meldung erfassen')).toHaveAccessibleDescription(/Erfassungsrecht/),
    );
    await userEvent.click(await taste('Meldung erfassen'));
    keinFormular();
  });

  it('steht nach dem Neuladen wieder da, ohne Recht nicht, und die Adresse ist dann geräumt', async () => {
    const { unmount } = renderSeite('meldungen?erfassen=meldung');
    await formular();
    unmount();
    nurLesen();
    renderSeite('meldungen?erfassen=meldung');
    await screen.findByText('Trupp 1');
    await waitFor(() => expect(ort()).toBe('meldungen'));
    keinFormular();
  });
});

describe('?neu=1', () => {
  it('öffnet das Formular und räumt sich aus der Adresse', async () => {
    renderSeite('meldungen?neu=1');
    await formular();
    expect(ort()).toBe('meldungen?erfassen=meldung');
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Schließen' }));
    expect(ort()).toBe('meldungen');
    keinFormular();
  });

  it('ersetzt eine Meldung in derselben Adresse', async () => {
    renderSeite('meldungen?meldung=1&neu=1');
    await formular();
    expect(ort()).toBe('meldungen?erfassen=meldung');
  });

  it('öffnet ohne Recht nichts, räumt aber auch dann', async () => {
    nurLesen();
    renderSeite('meldungen?neu=1');
    await waitFor(() => expect(ort()).toBe('meldungen'));
    keinFormular();
  });

  it('lässt ohne Recht stehen, was die Adresse sonst öffnet', async () => {
    nurLesen();
    renderSeite('meldungen?meldung=1&neu=1');
    await waitFor(() => expect(ort()).toBe('meldungen?meldung=1'));
    keinFormular();
  });

  it('entscheidet in der Sicht „Lage“ erst mit den Freigaben, und eine spätere öffnet nichts nach', async () => {
    stand.freigaben = { meldungen: { zugriff: false } };
    renderSeite('lagemeldungen?neu=1');
    await waitFor(() => expect(ort()).toBe('lagemeldungen'));
    keinFormular();
    expect(await taste('Lagemeldung erfassen')).toHaveAttribute('aria-disabled', 'true');
    stand.freigaben = {};
    await act(() => stand.client.invalidateQueries());
    await waitFor(async () =>
      expect(await taste('Lagemeldung erfassen')).not.toHaveAttribute('aria-disabled'),
    );
    keinFormular();
  });

  it('wirkt auch, wenn die Seite schon steht, und je Link einmal', async () => {
    renderSeite();
    await screen.findByText('Trupp 1');
    act(() => stand.geh('/einsaetze/7/meldungen?neu=1'));
    await formular();
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Schließen' }));
    keinFormular();
    act(() => stand.geh('/einsaetze/7/meldungen?neu=1'));
    await formular();
  });
});

describe('Speichern', () => {
  it('zeigt die neue Meldung und lässt das Formular leer für die nächste offen', async () => {
    renderSeite('meldungen?erfassen=meldung');
    await tippe('Deich hält');
    await erfasse();
    await screen.findByText('Nr. 111 erfasst');
    expect(gesendet()).toMatchObject([
      { absender: 'Florian 1', inhalt: 'Deich hält', meldungsart: 'sonstige' },
    ]);
    await waitFor(() => expect(gruppen()).toContain('Neu 2: Trupp 1, Florian 1'));
    expect(screen.getByRole('textbox', { name: 'Inhalt / Wortlaut' })).toHaveValue('');
    // Sie hat sie selbst erfasst: Das ist keine Neuigkeit.
    expect(screen.queryByRole('button', { name: /neue Meldung/ })).toBeNull();
  });

  it('hebt auf, was die neue Meldung nicht zeigte', async () => {
    renderSeite('meldungen?frage=in_arbeit&erfassen=meldung');
    await tippe('Deich hält');
    await erfasse();
    await waitFor(() => expect(ort()).toBe('meldungen?erfassen=meldung'));
    await waitFor(() => expect(gruppen()).toContain('Neu 2: Trupp 1, Florian 1'));
  });

  it('lässt einen Filter stehen, der sie zeigt', async () => {
    renderSeite('meldungen?frage=neu&erfassen=meldung');
    await tippe('Deich hält');
    await erfasse();
    await screen.findByText('Nr. 111 erfasst');
    expect(ort()).toBe('meldungen?frage=neu&erfassen=meldung');
  });

  it('behält alles, wenn der Server ablehnt, und sagt, warum', async () => {
    stand.ablehnung = { erfasse: 'Einsatz ist beendet' };
    renderSeite('meldungen?erfassen=meldung');
    await tippe('Deich hält');
    await erfasse();
    expect(await within(await formular()).findByText(/Einsatz ist beendet/)).toBeVisible();
    expect(screen.getByRole('textbox', { name: 'Inhalt / Wortlaut' })).toHaveValue('Deich hält');
  });

  it('erfasst aus der Sicht „Lage“ eine Lagemeldung, schließt und lädt die Lage neu', async () => {
    renderSeite('lagemeldungen');
    await userEvent.click(await taste('Lagemeldung erfassen'));
    await formular('Lagemeldung erfassen');
    await tippe('Deich hält');
    const davor = stand.abrufe.filter((a) => a.startsWith('/situation/reports')).length;
    stand.lagemeldungen = [lageVon(meldung(11, { absender: 'Florian 1' }))];
    await erfasse();
    await waitFor(() => expect(ort()).toBe('lagemeldungen'));
    expect(gesendet()).toMatchObject([{ meldungsart: 'lagemeldung' }]);
    keinFormular();
    await waitFor(() =>
      expect(stand.abrufe.filter((a) => a.startsWith('/situation/reports')).length).toBeGreaterThan(
        davor,
      ),
    );
    expect(await screen.findByText('Florian 1')).toBeVisible();
  });
});

describe('Lehnt der Server erst ab, wenn das Formular zu ist', () => {
  const GRUND = 'Meldung von Florian 1 nicht erfasst: Einsatz ist beendet';
  const wortlaut = () => screen.findByRole('textbox', { name: 'Inhalt / Wortlaut' });
  const imRahmen = () => document.querySelector('.ll-rahmen-ablehnung');
  /** Sendet und hält die Antwort auf, bis das Ergebnis gerufen wird. */
  const sendAndHold = async (ziel = 'meldungen?frage=neu&erfassen=meldung') => {
    let weiter = () => {};
    stand.halt = new Promise((los) => (weiter = los));
    stand.ablehnung = { erfasse: 'Einsatz ist beendet' };
    renderSeite(ziel);
    await tippe('Deich hält');
    await erfasse();
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
    return () => act(async () => weiter());
  };
  const verlasse = async () => {
    act(() => stand.geh('/weg'));
    await screen.findByText('woanders');
  };

  it('sagt es der Rahmen, und „Öffnen“ führt zum Text mit dem Grund', async () => {
    const antworte = await sendAndHold();
    await userEvent.click(within(await formular()).getByRole('button', { name: 'Schließen' }));
    await waitFor(keinFormular);
    await antworte();
    expect(await screen.findByText(GRUND)).toBeVisible();
    await userEvent.click(await taste('Öffnen'));
    const offen = await formular();
    expect(await wortlaut()).toHaveValue('Deich hält');
    expect(within(offen).getByRole('alert')).toHaveTextContent('Einsatz ist beendet');
    expect(imRahmen()).toBeNull();
  });

  it('auch von einer anderen Seite aus; danach geht sie hinaus und nichts bleibt zurück', async () => {
    const antworte = await sendAndHold();
    await verlasse();
    await antworte();
    await screen.findByText(GRUND);
    await userEvent.click(await taste('Öffnen'));
    expect(ort()).toBe('meldungen?erfassen=meldung');
    const offen = await formular();
    expect(await wortlaut()).toHaveValue('Deich hält');
    expect(screen.getByRole('combobox', { name: 'Absender' })).toHaveValue('Florian 1');
    expect(within(offen).getByRole('alert')).toHaveTextContent('Einsatz ist beendet');
    stand.ablehnung = {};
    await erfasse();
    await screen.findByText('Nr. 111 erfasst');
    expect(gesendet()[1]).toMatchObject({ absender: 'Florian 1', inhalt: 'Deich hält' });
    await waitFor(async () => expect(await wortlaut()).toHaveValue(''));
    expect(within(await formular()).queryByRole('alert')).toBeNull();
    await verlasse();
    act(() => stand.geh('/einsaetze/7/meldungen?erfassen=meldung'));
    expect(await wortlaut()).toHaveValue('');
  });

  it('bringt alles mit, was gewählt war', async () => {
    stand.ablehnung = { erfasse: 'Einsatz ist beendet' };
    renderSeite('meldungen?erfassen=meldung');
    await tippe('Deich hält');
    await userEvent.click(screen.getByRole('button', { name: 'Sofortmeldung' }));
    await erfasse();
    await screen.findByText(/Einsatz ist beendet/);
    await verlasse();
    act(() => stand.geh('/einsaetze/7/meldungen?erfassen=meldung'));
    expect(await wortlaut()).toHaveValue('Deich hält');
    await erfasse();
    await waitFor(() => expect(gesendet()).toHaveLength(2));
    const [erste, zweite] = gesendet().map((d) => ({ ...d, client_id: undefined }));
    expect(erste).toMatchObject({ meldungsart: 'sofortmeldung', bestaetigung_pflicht: true });
    expect(zweite).toEqual(erste);
  });

  it('wer vor der Antwort zurückkommt, sieht, dass sie noch unterwegs ist, dann den Text', async () => {
    const antworte = await sendAndHold();
    await verlasse();
    act(() => stand.geh('/einsaetze/7/meldungen?erfassen=meldung'));
    expect(await screen.findByText('Die vorige wird noch gesendet.')).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Inhalt / Wortlaut' })).toBeNull();
    await antworte();
    expect(await wortlaut()).toHaveValue('Deich hält');
  });

  it('„Verwerfen“ beginnt eine leere', async () => {
    const antworte = await sendAndHold();
    await verlasse();
    await antworte();
    await screen.findByText(GRUND);
    act(() => stand.geh('/einsaetze/7/meldungen?erfassen=meldung'));
    expect(await wortlaut()).toHaveValue('Deich hält');
    await userEvent.click(await taste('Verwerfen'));
    await waitFor(async () => expect(await wortlaut()).toHaveValue(''));
    expect(within(await formular()).queryByRole('alert')).toBeNull();
    await verlasse();
    act(() => stand.geh('/einsaetze/7/meldungen?erfassen=meldung'));
    expect(await wortlaut()).toHaveValue('');
  });

  it('eine Lagemeldung kommt in ihrer Sicht wieder, mit dem Ort', async () => {
    let weiter = () => {};
    stand.halt = new Promise((los) => (weiter = los));
    stand.ablehnung = { erfasse: 'Einsatz ist beendet' };
    renderSeite('lagemeldungen?erfassen=lagemeldung');
    await tippe('Deich hält');
    await userEvent.click(screen.getByText('Weitere Angaben'));
    await userEvent.type(await screen.findByLabelText('Ort (optional)'), 'Deich Nord');
    await erfasse();
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
    await verlasse();
    await act(async () => weiter());
    await screen.findByText('Lagemeldung von Florian 1 nicht erfasst: Einsatz ist beendet');
    await userEvent.click(await taste('Öffnen'));
    expect(ort()).toBe('lagemeldungen?erfassen=lagemeldung');
    expect(await wortlaut()).toHaveValue('Deich hält');
    stand.ablehnung = {};
    await erfasse();
    await waitFor(() => expect(gesendet()).toHaveLength(2));
    expect(gesendet()[1]).toMatchObject({ meldungsart: 'lagemeldung', lage_ort: 'Deich Nord' });
  });

  it('kommt sie an, bleibt auch nach dem Weggehen nichts zurück', async () => {
    const antworte = await sendAndHold();
    stand.ablehnung = {};
    await verlasse();
    await antworte();
    await screen.findByText('Nr. 111 erfasst');
    expect(imRahmen()).toBeNull();
    act(() => stand.geh('/einsaetze/7/meldungen?erfassen=meldung'));
    expect(await wortlaut()).toHaveValue('');
  });
});

describe('Nicht gesendet', () => {
  it('steht über „Neu“ und zählt nicht', async () => {
    renderSeite('meldungen?erfassen=meldung');
    await tippe('Deich hält');
    await waitFor(() => expect(screen.getByText('Trupp 1')).toBeVisible());
    act(() => setzeOnline(false));
    await erfasse();
    await screen.findByText(/Offline vorgemerkt: Meldung von Florian 1/);
    const kopf = await screen.findByRole('heading', { name: 'Nicht gesendet' });
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining(['Nicht gesendet', 'Neu 1']),
    );
    const neu = screen.getByRole('heading', { name: 'Neu 1' });
    expect(kopf.compareDocumentPosition(neu)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(within(kopf.closest('section')!).getByText(/Deich hält/)).toBeVisible();
    expect(await taste('neu 1')).toBeVisible();
  });

  /** Eine Meldung und eine Lagemeldung liegen noch hier, das Senden kommt nicht durch. */
  const holdZwei = async () => {
    stand.ohneAntwort = 'erfasse';
    for (const [inhalt, meldungsart] of [
      ['Deich hält', 'sonstige'],
      ['Pegel steigt', 'lagemeldung'],
    ] as const)
      await schreibaktionEinreihen(benutzerFixture().id, 7, {
        art: 'meldung',
        daten: { absender: 'Florian 1', inhalt, meldungsart, client_id: inhalt } as NeueMeldung,
      });
  };
  /** Steht es da, über allem anderen aus der Liste? */
  const expectOben = async (...inhalte: string[]) => {
    const kopf = await screen.findByRole('heading', { name: 'Nicht gesendet' });
    expect(screen.getAllByRole('heading', { level: 2 })[0]).toBe(kopf);
    const texte = [...kopf.closest('section')!.querySelectorAll('.ll-meldung-text')];
    expect(texte.map((t) => t.textContent)).toEqual(inhalte);
  };

  it.each([
    ['meldungen', /Trupp 1/],
    ['meldungen?frage=neu', /Trupp 1/],
    ['meldungen?frage=in_arbeit', 'Nichts in Arbeit.'],
    ['meldungen?frage=erledigt', /Trupp 9/],
    ['meldungen?nur=bestaetigung', /aufheben/],
    ['meldungen?richtung=extern', /aufheben/],
  ])('steht über der Liste, gleich was sie zeigt: %s', async (ziel, da) => {
    await holdZwei();
    stand.meldungen.push(meldung(9, { status: 'erledigt', ist_offen: false }));
    renderSeite(ziel);
    expect((await screen.findAllByText(da))[0]).toBeVisible();
    await expectOben('Deich hält', 'Pegel steigt');
  });

  it('auch über „Zuerst“, bei einer Suche und wenn sonst nichts dasteht', async () => {
    await holdZwei();
    stand.meldungen = [meldung(1, { prioritaet: 'sofort', meldungsart: 'sofortmeldung' })];
    renderSeite();
    await screen.findByRole('heading', { name: 'Zuerst 1' });
    await expectOben('Deich hält', 'Pegel steigt');
    await userEvent.type(screen.getByRole('textbox', { name: /^Suche/ }), 'gibt es nicht');
    await screen.findByText('kein Treffer');
    await expectOben('Deich hält', 'Pegel steigt');
  });

  it.each([
    ['meldungen', 'reports', ['Deich hält', 'Pegel steigt']],
    ['lagemeldungen', 'situation/reports', ['Pegel steigt']],
  ])('auch solange die Liste lädt und wenn sie nicht kommt: %s', async (ziel, route, da) => {
    await holdZwei();
    let weiter = () => {};
    const halt = new Promise<void>((los) => (weiter = los));
    server.use(
      http.get(`/api/incidents/7/${route}`, async () => {
        await halt;
        return HttpResponse.json({ error: 'Störung am Server' }, { status: 500 });
      }),
    );
    renderSeite(ziel);
    await expectOben(...da);
    expect(document.querySelector('.ll-listenseite')).toHaveTextContent(/meldungen.*lädt/i);
    expect(gruppen()).toEqual(['Nicht gesendet: ']);
    await act(async () => weiter());
    await screen.findByText(/Störung am Server/, undefined, { timeout: 4000 });
    await expectOben(...da);
  });

  it.each(['lagemeldungen', 'lagemeldungen?ort=ohne', 'lagemeldungen?richtung=extern'])(
    'in der Lage nur die Lagemeldungen: %s',
    async (ziel) => {
      await holdZwei();
      stand.meldungen = [meldung(1, { lagerelevant: true })];
      stand.lagemeldungen = [lageVon(stand.meldungen[0], { is_neu: true })];
      renderSeite(ziel);
      await screen.findByText(ziel === 'lagemeldungen' ? /Noch einarbeiten/ : /aufheben/);
      await expectOben('Pegel steigt');
      await userEvent.type(screen.getByRole('textbox', { name: /^Suche/ }), 'gibt es nicht');
      await screen.findByText('kein Treffer');
      await expectOben('Pegel steigt');
    },
  );
});
