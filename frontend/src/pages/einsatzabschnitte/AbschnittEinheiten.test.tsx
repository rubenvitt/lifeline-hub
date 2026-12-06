import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import type { Einheit, Einsatzabschnitt } from '../../api/types';
import { oeffne, optionenVon, waehle } from '../../test/auswahlListe';
import AbschnittEinheiten, { type AbschnittEinheitenProps } from './AbschnittEinheiten';

/**
 * „Zugeordnete Einheiten“ im Abschnitt-Detail (LLH-2410, `frontend/AGENTS.md`, „Eine Verknüpfung
 * steht an beiden Enden“): Einheiten lassen sich hier hinzufügen, anlegen und lösen; gelöst hält
 * die Zeile „Gelöst · Rückgängig“ („Beenden: Verb, Ort und Sicherung je Art“).
 */

const FELD = 'Einheit hinzufügen';
const abschnitt = (id: number, name: string) =>
  ({ id, einsatz_id: 1, name, ueber_abschnitt_id: null }) as unknown as Einsatzabschnitt;
const nord = abschnitt(5, 'Nord');
const sued = abschnitt(6, 'Süd');
const einheit = (
  id: number,
  name: string,
  abschnittId: number | null,
  ueber: number | null = null,
) =>
  ({
    id,
    einsatz_id: 1,
    name,
    abschnitt_id: abschnittId,
    ueber_einheit_id: ueber,
    typ_label: null,
    ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 2 },
    ist_kumuliert: { fuehrer: 0, unterfuehrer: 0, mannschaft: 2 },
  }) as unknown as Einheit;

const zug = einheit(10, '1. Zug', 5);
const trupp = einheit(11, 'Trupp', null, 10);
const frei = einheit(12, 'Gruppe frei', null);
const staffel = einheit(13, 'Staffel Süd', 6);

function zeige(teil: Partial<AbschnittEinheitenProps> = {}) {
  const props: AbschnittEinheitenProps = {
    einsatzId: 1,
    abschnitt: nord,
    einheiten: [zug, trupp, frei, staffel],
    abschnitte: [nord, sued],
    darfZuordnen: true,
    laeuft: false,
    fehler: null,
    onZuordnen: vi.fn(),
    onLoesen: vi.fn(),
    onRueckgaengig: vi.fn(),
    ...teil,
  };
  const ansicht = renderMitProviders(<AbschnittEinheiten {...props} />);
  return { props, ansicht };
}

const zeile = (name: string) => screen.getByText(name).closest<HTMLElement>('li')!;

describe('AbschnittEinheiten', () => {
  it('bietet freie Einheiten zuerst, dann die anderer Abschnitte; wählen ordnet zu', async () => {
    const { props } = zeige();
    await oeffne(FELD);
    expect(optionenVon(FELD)).toEqual(['Gruppe frei', 'Staffel Süd']);
    await waehle(FELD, 'Staffel Süd');
    expect(props.onZuordnen).toHaveBeenCalledWith(staffel);
  });

  it('legt einen unbekannten Namen gleich in diesem Abschnitt an', async () => {
    let body: unknown;
    server.use(
      http.post('/api/incidents/1/units', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ ...frei, id: 20, name: '3. Zug', abschnitt_id: 5 });
      }),
    );
    zeige();
    await userEvent.type(screen.getByRole('combobox', { name: FELD }), '3. Zug');
    await waehle(FELD, '„3. Zug“ als Einheit anlegen');
    await waitFor(() => expect(body).toEqual({ name: '3. Zug', abschnitt_id: 5 }));
  });

  it('ein vorhandener Name bietet kein Anlegen an', async () => {
    zeige();
    await userEvent.type(screen.getByRole('combobox', { name: FELD }), 'staffel süd');
    expect(optionenVon(FELD).some((o) => o.includes('anlegen'))).toBe(false);
  });

  it('löst eine Einheit mit eigenem Abschnitt über ihr ⋮; eine geerbte hat kein ⋮', async () => {
    const { props } = zeige();
    expect(within(zeile('Trupp')).queryByRole('button', { name: 'Aktionen zu Trupp' })).toBeNull();
    await userEvent.click(
      within(zeile('1. Zug')).getByRole('button', { name: 'Aktionen zu 1. Zug' }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Aus Abschnitt lösen' }));
    expect(props.onLoesen).toHaveBeenCalledWith(zug, expect.any(Function));
  });

  it('gelöst hält die Zeile „Gelöst · Rückgängig“; Rückgängig ruft den Rückweg', async () => {
    const onLoesen = vi.fn((_e: Einheit, beiErfolg: () => void) => beiErfolg());
    const { props, ansicht } = zeige({ onLoesen });
    await userEvent.click(
      within(zeile('1. Zug')).getByRole('button', { name: 'Aktionen zu 1. Zug' }),
    );
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Aus Abschnitt lösen' }));
    // Der Zug steht nicht mehr im Abschnitt (der Trupp erbte über ihn und geht mit).
    ansicht.rerender(
      <AbschnittEinheiten
        {...props}
        onLoesen={onLoesen}
        einheiten={[{ ...zug, abschnitt_id: null }, trupp, frei, staffel]}
      />,
    );
    const gehalten = zeile('1. Zug');
    expect(within(gehalten).getByRole('button', { name: '1. Zug gelöst' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await userEvent.click(
      within(gehalten).getByRole('button', { name: 'Rückgängig: 1. Zug zurück in Nord' }),
    );
    expect(props.onRueckgaengig).toHaveBeenCalledWith(zug, expect.any(Function));
  });

  it('ohne Recht zum Zuordnen weder Auswahl noch ⋮', () => {
    zeige({ darfZuordnen: false });
    expect(screen.queryByRole('combobox', { name: FELD })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Aktionen zu 1. Zug' })).toBeNull();
  });

  it('nennt den Grund einer Ablehnung unter der Liste', () => {
    zeige({ fehler: { fehler: new Error('kaputt'), titel: 'Nicht gelöst' } });
    expect(screen.getByText('Nicht gelöst')).toBeInTheDocument();
  });
});
