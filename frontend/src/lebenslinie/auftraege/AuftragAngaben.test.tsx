import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Auftrag } from '../../api/types';
import { aendere, akte, renderSeite, resetStand, stand } from './auftraegeUmgebung';
import { auftrag, empfaenger, LAEUFT, QUITTIERT, VOLLZOGEN } from './auftragFixture';

// MapLibre läuft in jsdom nicht; der Ausschnitt hat eigene Tests.
vi.mock('../../anzeige/Kartenausschnitt', () => ({
  Kartenausschnitt: ({ etikett }: { etikett: string }) => <div role="img" aria-label={etikett} />,
}));

beforeEach(() => {
  localStorage.clear();
  resetStand();
});
afterEach(() => vi.useRealTimers());

const BERICHTIGBAR = { berichtigbar: true, fristen_aenderbar: true };
const open = async (teil: Partial<Auftrag>) => {
  stand.auftraege = [auftrag(1, teil)];
  renderSeite('auftraege?auftrag=1');
  const a = await akte('Auftrag 1');
  await within(a).findByText('Auftragstext 1');
  await waitFor(() => expect(a.querySelector('.ll-akte-fuss')).not.toBeNull());
  return a;
};
const wert = (name: string | RegExp) => screen.findByRole('button', { name });
const aendereWert = async (name: string, taste: RegExp, text: string) => {
  await userEvent.click(await wert(taste));
  const feld = await screen.findByRole('textbox', { name });
  await userEvent.clear(feld);
  await userEvent.type(feld, text);
  return feld;
};
const uebernimm = async () => userEvent.click(await wert(/^(Übernehmen|Trotzdem übernehmen)$/));
const patch = (n = 0) => JSON.parse(stand.schritte[n].replace(/^berichtige 1 /, ''));

describe('Fristen', () => {
  it('ändert jede für sich, auch noch nach der Quittung', async () => {
    await open({ ...LAEUFT, fristen_aenderbar: true });
    await aendereWert('Erledigen bis', /^Erledigen bis/, '+30');
    await uebernimm();
    await waitFor(() => expect(stand.schritte).toHaveLength(1));
    expect(Object.keys(patch())).toEqual(['erledigungsfrist_at']);
    expect(patch().erledigungsfrist_at).toMatch(/^\d{4}-/);
    expect(await wert(/^Erledigen bis \d{4}/)).toBeInTheDocument();
  });

  it('leert sie mit einem leeren Feld', async () => {
    await open({ ...BERICHTIGBAR, frist_at: '2026-01-01 10:15:00' });
    await userEvent.click(await wert(/^Quittieren bis/));
    await userEvent.clear(screen.getByRole('textbox', { name: 'Quittieren bis' }));
    await uebernimm();
    await waitFor(() => expect(patch()).toEqual({ frist_at: null }));
  });

  it('nennt, was nicht zu lesen ist, und schickt nichts', async () => {
    await open(BERICHTIGBAR);
    const feld = await aendereWert('Quittieren bis', /^Quittieren bis/, 'bald');
    await uebernimm();
    expect(feld).toHaveAccessibleDescription(/Zeit nicht lesbar. Beispiel: 1405/);
    expect(stand.schritte).toEqual([]);
  });

  it.each(['Quittieren bis', 'Erledigen bis'])(
    '„%s“: Eine Uhrzeit, die eben verstrich, wird nicht still zur Frist von morgen',
    async (name) => {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-01-01T13:20:00Z') });
      await open(BERICHTIGBAR);
      // In Berlin ist es 14:20.
      const feld = await aendereWert(name, new RegExp(`^${name}`), '1400');
      await uebernimm();
      expect(feld).toHaveAccessibleDescription(/Diese Zeit ist schon vorbei\./);
      expect(stand.schritte).toEqual([]);
      await userEvent.clear(feld);
      await userEvent.type(feld, '1430');
      await uebernimm();
      await waitFor(() => expect(stand.schritte).toHaveLength(1));
      expect(Object.values(patch())).toEqual(['2026-01-01 13:30:00']);
    },
  );

  it('stehen nach dem Vollzug nur noch da', async () => {
    const a = await open(VOLLZOGEN);
    expect(within(a).getByText('Quittieren bis')).toBeInTheDocument();
    expect(within(a).queryByRole('button', { name: /^Quittieren bis/ })).toBeNull();
  });
});

describe('Angaben', () => {
  it('zeigt Mittel und Ziel auch leer, den Rest zugeklappt', async () => {
    const a = await open(BERICHTIGBAR);
    const teil = within(a).getByRole('region', { name: 'Angaben' });
    expect(await wert('Mittel eintragen')).toBeInTheDocument();
    expect(await wert('Ziel / Ort eintragen')).toBeInTheDocument();
    expect(within(teil).getByText('Weitere Angaben')).toBeInTheDocument();
  });

  it('ändert Mittel und Dringlichkeit am Wort', async () => {
    await open(BERICHTIGBAR);
    await aendereWert('Mittel', /^Mittel/, '2 Boote');
    await uebernimm();
    await waitFor(() => expect(patch()).toEqual({ mittel: '2 Boote' }));
    await userEvent.click(await wert(/^Dringlichkeit/));
    await userEvent.click(await screen.findByRole('radio', { name: 'Sofort' }));
    await waitFor(() => expect(patch(1)).toEqual({ prioritaet: 'sofort' }));
  });

  it('überschreibt nicht still, was jemand anders inzwischen eintrug', async () => {
    const a = await open({ ...BERICHTIGBAR, mittel: '1 Boot' });
    await aendereWert('Mittel', /^Mittel/, '2 Boote');
    aendere(1, () => ({ mittel: '3 Boote' }));
    await uebernimm();
    expect(await within(a).findByRole('alert')).toHaveTextContent('Inzwischen geändert: 3 Boote');
    expect(stand.schritte).toEqual([]);
    await uebernimm();
    await waitFor(() => expect(patch()).toEqual({ mittel: '2 Boote' }));
  });

  it('behält das Getippte, wenn jemand währenddessen quittiert, und sagt, warum es nicht geht', async () => {
    const a = await open(BERICHTIGBAR);
    const feld = await aendereWert('Mittel', /^Mittel/, '2 Boote');
    aendere(1, () => ({ empfaenger: [empfaenger(1, QUITTIERT)], berichtigbar: false }));
    stand.ablehnung = { berichtige: 'Nach der ersten Quittung nicht mehr zu berichtigen' };
    await uebernimm();
    expect(await within(a).findByRole('alert')).toHaveTextContent(
      'Nach der ersten Quittung nicht mehr zu berichtigen',
    );
    await waitFor(() => expect(within(a).getAllByText('nicht mehr änderbar')).not.toEqual([]));
    expect(feld).toBeInTheDocument();
    expect(feld).toHaveValue('2 Boote');
  });

  it('hält ein aufgeklapptes Feld, auch wenn jemand währenddessen quittiert', async () => {
    await open(BERICHTIGBAR);
    await userEvent.click(screen.getByText('Weitere Angaben'));
    const feld = await aendereWert('Weg', /^Weg/, 'über Nord');
    aendere(1, () => ({ empfaenger: [empfaenger(1, QUITTIERT)], berichtigbar: false }));
    await act(() => stand.client.invalidateQueries());
    await waitFor(() => expect(screen.getAllByText('nicht mehr änderbar')).not.toEqual([]));
    expect(feld).toBeInTheDocument();
    expect(feld).toHaveValue('über Nord');
  });

  it('zeigt das Ziel mit Punkt auf einer kleinen Karte, nur mit Freigabe der Lagekarte', async () => {
    await open({ ort: 'Deich', ort_lat: 53.5, ort_lon: 10 });
    expect(await screen.findByRole('img', { name: 'Ziel von Auftrag 1' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Auf der Lagekarte zeigen' })).toBeInTheDocument();
  });

  it('ändert das Ziel; leer nimmt der Server den Punkt mit', async () => {
    await open({ ...BERICHTIGBAR, ort: 'Deich', ort_lat: 53.5, ort_lon: 10 });
    await userEvent.click(await wert('Ziel / Ort Deich'));
    const feld = await screen.findByRole('textbox', { name: 'Ziel / Ort' });
    expect(feld).toHaveFocus();
    await userEvent.type(feld, ' Nord');
    await uebernimm();
    await waitFor(() => expect(patch()).toEqual({ ort: 'Deich Nord', ort_lat: 53.5, ort_lon: 10 }));
    await userEvent.click(await wert('Ziel / Ort Deich Nord'));
    await userEvent.clear(await screen.findByRole('textbox', { name: 'Ziel / Ort' }));
    await uebernimm();
    await waitFor(() => expect(patch(1)).toEqual({ ort: null }));
  });
});
