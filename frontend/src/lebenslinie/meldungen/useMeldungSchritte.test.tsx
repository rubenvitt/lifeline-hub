import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import type { Meldung } from '../../api/types';
import { AuthProvider, useAuth } from '../../auth/AuthContext';
import { neuerQueryClient } from '../../test/utils';
import { QuittungPlatz, QuittungProvider } from '../bausteine';
import { SchritteProvider, useSchritte } from '../kraefte/SchritteContext';
import { meldungWeg } from '../kraefte/useRueckwege';
import { BEI_MIR, erledigt, IN_ARBEIT, meldung, PFLICHT_OFFEN } from './meldungFixture';
import { resetStand, stand } from './meldungenUmgebung';
import { useMeldungSchritte } from './useMeldungSchritte';

const OFFENE = einsatzKeys.meldungenPhase(7, 'offen', 'alle');
const GELESEN = { status: 'gesichtet' } as const;

async function setup(...meldungen: Meldung[]) {
  stand.meldungen = meldungen;
  const client = neuerQueryClient();
  client.setQueryDefaults(OFFENE, { gcTime: Infinity });
  client.setQueryData(
    OFFENE,
    meldungen.filter((m) => m.ist_offen),
  );
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AuthProvider>
          <QuittungProvider>
            <SchritteProvider einsatzId={7}>
              {children}
              <QuittungPlatz />
            </SchritteProvider>
          </QuittungProvider>
        </AuthProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
  const { result } = renderHook(
    () => ({
      schritte: useMeldungSchritte(7),
      wege: useSchritte().wege,
      person: useAuth().benutzer,
    }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.person).toBeTruthy());
  return {
    client,
    schritte: () => result.current.schritte,
    weg: (id = 1) => result.current.wege.get(meldungWeg(id)),
    offene: () => client.getQueryData<Meldung[]>(OFFENE)!,
  };
}
const quittung = () => document.querySelector('.ll-quittung')?.textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  resetStand();
});

describe('useMeldungSchritte', () => {
  it('Gelesen gilt sofort in der Liste und lässt sich zurücknehmen', async () => {
    const m = meldung(1);
    const { schritte, weg, offene } = await setup(m);
    await act(() => schritte().lies(m));
    expect(offene()[0].status).toBe('gesichtet');
    expect(weg()?.text).toBe('Nr. 101 gelesen');
    expect(quittung()).toContain('Nr. 101 gelesen');
    await act(() => weg()!.zuruecknehmen());
    expect(stand.schritte).toEqual(['status 1 gesichtet', 'status 1 neu']);
    expect(offene()[0].status).toBe('neu');
    expect(weg()).toBeUndefined();
  });

  it('Erledigt nimmt sie aus der Liste, zurück steht sie wieder da wie zuvor', async () => {
    const m = meldung(1, BEI_MIR);
    const { schritte, weg, offene } = await setup(m, meldung(2));
    await act(() => schritte().erledige(m));
    expect(offene().map(({ id }) => id)).toEqual([2]);
    await act(() => weg()!.zuruecknehmen());
    expect(stand.schritte[1]).toBe('status 1 in_bearbeitung');
    expect(offene().map(({ id }) => id)).toContain(1);
  });

  it.each([
    ['gelesen', meldung(1), GELESEN, 'lies'],
    ['erledigt', meldung(1, GELESEN), erledigt('10:30'), 'erledige'],
    // „Gelesen“ öffnete sie sonst wieder.
    ['erledigt', meldung(1), erledigt('10:30'), 'lies'],
    [
      'wieder geöffnet',
      meldung(1, erledigt('10:30')),
      { ...GELESEN, ist_offen: true },
      'oeffneWieder',
    ],
  ] as const)(
    'Hat sie inzwischen jemand anders %s, steht das da, und niemand nimmt es ihm zurück',
    async (wort, gesehen, inzwischen, schritt) => {
      const { schritte, weg } = await setup(gesehen);
      stand.meldungen = [{ ...gesehen, ...inzwischen }];
      await act(() => schritte()[schritt](gesehen));
      expect(quittung()).toBe(`Nr. 101 inzwischen ${wort}`);
      expect(weg()).toBeUndefined();
      expect(stand.schritte).toEqual([]);
    },
  );

  it('Übernehmen setzt erst die Person, dann den Status; zurück ebenso', async () => {
    const m = meldung(1, GELESEN);
    const { schritte, weg, offene } = await setup(m);
    await act(() => schritte().uebernimm(m));
    expect(stand.schritte).toEqual(['takeovers 1', 'status 1 in_bearbeitung']);
    expect(offene()[0]).toMatchObject({ status: 'in_bearbeitung', bearbeiter_id: 1 });
    expect(weg()?.text).toBe('Nr. 101 übernommen');
    await act(() => weg()!.zuruecknehmen());
    expect(stand.schritte.slice(2)).toEqual(['return 90', 'status 1 gesichtet']);
    expect(offene()[0]).toMatchObject({ status: 'gesichtet', bearbeiter_id: null });
  });

  it('hat sie schon jemand, bleibt der Status, und der Text des Servers kommt an', async () => {
    const m = meldung(1, GELESEN);
    stand.ablehnung = { takeovers: 'S2 hat das schon übernommen, seit 2151' };
    const { schritte, weg } = await setup(m);
    await act(() =>
      expect(schritte().uebernimm(m)).rejects.toThrow('S2 hat das schon übernommen, seit 2151'),
    );
    expect(stand.schritte).toEqual(['takeovers 1']);
    expect(weg()).toBeUndefined();
  });

  it('scheitert danach der Status, bleibt die Übernahme, und der Fehler sagt es', async () => {
    const m = meldung(1, GELESEN);
    stand.ablehnung = { status: 'Störung' };
    const { schritte } = await setup(m);
    await act(() =>
      expect(schritte().uebernimm(m)).rejects.toThrow(
        'Übernommen, aber nicht als in Arbeit eingetragen: Störung',
      ),
    );
    expect(stand.schritte).toEqual(['takeovers 1', 'status 1 in_bearbeitung']);
    expect(stand.uebernahmen).toHaveLength(1);
  });

  it('hat inzwischen jemand anders übernommen, fasst das Zurücknehmen nichts an', async () => {
    const m = meldung(1, GELESEN);
    const { schritte, weg } = await setup(m);
    await act(() => schritte().uebernimm(m));
    stand.ablehnung = { return: 'Die Übernahme ist beendet' };
    await act(() => expect(weg()!.zuruecknehmen()).rejects.toThrow('Die Übernahme ist beendet'));
    expect(stand.schritte.slice(2)).toEqual(['return 90']);
  });

  it('von jemandem übernehmen weist zu und lässt sich nicht zurücknehmen', async () => {
    const m = meldung(1, IN_ARBEIT);
    const { schritte, weg } = await setup(m);
    await act(() => schritte().uebernimmVon(m, 'S2'));
    expect(stand.schritte).toEqual(['assign 1 1', 'takeovers 1']);
    expect(quittung()).toContain('Nr. 101 von S2 übernommen');
    expect(weg()).toBeUndefined();
  });

  it('kommt dabei jemand Drittes dazwischen, steht der Text des Servers da', async () => {
    const m = meldung(1, IN_ARBEIT);
    stand.ablehnung = { takeovers: 'S4 hat das schon übernommen, seit 2152' };
    const { schritte } = await setup(m);
    await act(() => expect(schritte().uebernimmVon(m, 'S2')).rejects.toThrow(/^S4 hat das/));
    expect(quittung()).toBe('');
  });

  it('eine Bestätigung lässt sich nicht zurücknehmen und beendet den Rückweg davor', async () => {
    const m = meldung(1, PFLICHT_OFFEN);
    const { schritte, weg, offene } = await setup(m);
    await act(() => schritte().lies(m));
    await act(() => schritte().bestaetige(m));
    expect(offene()[0].ist_bestaetigt).toBe(true);
    expect(quittung()).toContain('Empfang von Nr. 101 bestätigt');
    expect(weg()).toBeUndefined();
  });

  it.each([
    ['ohne Bearbeiter als gelesen', {}, 'gesichtet'],
    [
      'mit Bearbeiter in Arbeit',
      { bearbeiter_id: 3, bearbeiter_name: 'M. Beispiel' },
      'in_bearbeitung',
    ],
  ])('öffnet eine erledigte wieder, %s', async (_, teil, status) => {
    const m = meldung(1, { ...erledigt('11:00'), ...teil });
    const { schritte, offene } = await setup(m);
    await act(() => schritte().oeffneWieder(m));
    expect(stand.schritte).toEqual([`status 1 ${status}`]);
    expect(offene()).toHaveLength(1);
  });
});
