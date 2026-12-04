import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useLocation } from 'react-router';
import { server } from '../../test/server';
import { neuerQueryClient, renderMitProviders } from '../../test/utils';
import {
  AnzeigeKonventionenProvider,
  DruckKonventionen,
  EinsatzAnzeigeProvider,
  useAnzeigeKonventionen,
} from '../../anzeige/AnzeigeKonventionenContext';
import { einsatzKeys } from '../../api/queryKeys';
import {
  aufgeloesteSchreibweise,
  einsatzSchreibweiseLabel,
  schreibweiseParam,
} from '../../anzeige/schreibweise';
import { setzeZeitdarstellung } from '../../anzeige/zeitDarstellungStore';
import DruckKnopf from './DruckKnopf';
import DruckVorschau from './DruckVorschau';
import { setzeDruckSchreibweise } from './druckSchreibweise';

/**
 * Schreibweise der Zeiten in Druck und Bild-Anlage (LLH-2435): Vorgabe die des Einsatzes, wählbar
 * Taktisch oder Datum und Uhrzeit, die Wahl am Gerät wirkt dort nie.
 */

const ZEIT = '2026-10-10 12:30:00'; // 14:30 in Berlin
const ORG = { id: 1, name: 'DRK Kreisverband Musterstadt', tz_organisation: null };

function Zeit() {
  const { zeitpunkt } = useAnzeigeKonventionen();
  return <span data-testid="zeit">{zeitpunkt(ZEIT)}</span>;
}

function Adresse() {
  const ort = useLocation();
  return <span data-testid="adresse">{ort.search}</span>;
}

const zeit = () => screen.getByTestId('zeit').textContent;

let drucke: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  drucke = vi.spyOn(window, 'print').mockImplementation(() => {});
  server.use(http.get('/api/organization', () => HttpResponse.json(ORG)));
});

afterEach(() => {
  drucke.mockRestore();
  act(() => {
    setzeZeitdarstellung(null);
    setzeDruckSchreibweise('einsatz');
  });
});

describe('schreibweise.ts', () => {
  it('„einsatz“ nimmt die Darstellung des Einsatzes, sonst die Wahl', () => {
    expect(aufgeloesteSchreibweise('einsatz', 'datum_uhrzeit')).toBe('datum_uhrzeit');
    expect(aufgeloesteSchreibweise('einsatz', null)).toBe('taktisch');
    expect(aufgeloesteSchreibweise('taktisch', 'datum_uhrzeit')).toBe('taktisch');
  });
  it('auf dem Draht fehlt „einsatz“', () => {
    expect(schreibweiseParam('einsatz')).toBeUndefined();
    expect(schreibweiseParam('datum_uhrzeit')).toBe('datum_uhrzeit');
  });
  it('die Vorgabe nennt, was der Einsatz vorgibt', () => {
    expect(einsatzSchreibweiseLabel('taktisch')).toBe('Einsatz (taktisch)');
    expect(einsatzSchreibweiseLabel('datum_uhrzeit')).toBe('Einsatz (datum und uhrzeit)');
  });
});

/** Einsatz taktisch, Gerät auf Datum und Uhrzeit: am Schirm gilt das Gerät. */
function mitEinsatz(ui: ReactElement, route = '/') {
  const client = neuerQueryClient();
  client.setQueryData(einsatzKeys.einstellungen(1), {
    einsatz_id: 1,
    zeitzone: 'Europe/Berlin',
    zeitdarstellung: 'taktisch',
    org_defaults: { org_id: 1 },
  });
  server.use(
    http.get('/api/incidents/1/settings', () =>
      HttpResponse.json({
        einsatz_id: 1,
        zeitzone: 'Europe/Berlin',
        zeitdarstellung: 'taktisch',
        org_defaults: { org_id: 1 },
      }),
    ),
  );
  act(() => setzeZeitdarstellung('datum_uhrzeit'));
  return renderMitProviders(<EinsatzAnzeigeProvider einsatzId={1}>{ui}</EinsatzAnzeigeProvider>, {
    client,
    route,
  });
}

describe('DruckKonventionen', () => {
  it('ohne Wahl die Darstellung des Einsatzes, nie die des Geräts', () => {
    mitEinsatz(
      <DruckKonventionen>
        <Zeit />
      </DruckKonventionen>,
    );
    expect(zeit()).toBe('101430okt26');
  });

  it('mit Wahl deren Darstellung', () => {
    mitEinsatz(
      <DruckKonventionen zeitdarstellung="datum_uhrzeit">
        <Zeit />
      </DruckKonventionen>,
    );
    expect(zeit()).toBe('10.10.26 14:30');
  });

  it('`nurImDruck`: am Schirm das Gerät, im Druck die Wahl', () => {
    renderMitProviders(
      <AnzeigeKonventionenProvider
        konventionen={{ zeitzone: 'Europe/Berlin', zeitdarstellung: 'datum_uhrzeit' }}
      >
        <DruckKonventionen nurImDruck zeitdarstellung="taktisch">
          <Zeit />
        </DruckKonventionen>
      </AnzeigeKonventionenProvider>,
    );
    expect(zeit()).toBe('10.10.26 14:30');
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(zeit()).toBe('101430okt26');
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
    expect(zeit()).toBe('10.10.26 14:30');
  });
});

describe('Druckansicht (DruckVorschau)', () => {
  it('Vorschau und Papier in der Schreibweise des Einsatzes; die Wahl steht in der Adresse', async () => {
    mitEinsatz(
      <DruckVorschau>
        <DruckKnopf />
        <Zeit />
        <Adresse />
      </DruckVorschau>,
    );
    // Das Gerät wählt Datum und Uhrzeit, die Vorschau zeigt trotzdem den Einsatz.
    expect(zeit()).toBe('101430okt26');
    // Der Winkel am Knopf wählt die Ansicht (der Kopf bleibt einzeilig) und hebt die geltende hervor.
    await userEvent.click(screen.getByRole('button', { name: 'Schreibweise des Drucks' }));
    const menue = await screen.findByRole('menu');
    expect(
      within(menue)
        .getAllByRole('menuitem')
        .map((e) => e.textContent),
    ).toEqual(['Einsatz (taktisch)', 'Taktisch', 'Datum und Uhrzeit']);
    expect(within(menue).getByRole('menuitem', { name: 'Einsatz (taktisch)' })).toHaveClass(
      'ant-dropdown-menu-item-selected',
    );

    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Datum und Uhrzeit' }));
    // Wählen druckt nicht, es stellt Vorschau und Papier um.
    expect(drucke).not.toHaveBeenCalled();
    expect(zeit()).toBe('10.10.26 14:30');
    expect(screen.getByTestId('adresse').textContent).toBe('?schreibweise=datum_uhrzeit');
  });

  it('liest die Wahl aus der Adresse', () => {
    mitEinsatz(
      <DruckVorschau>
        <Zeit />
      </DruckVorschau>,
      '/druck?schreibweise=datum_uhrzeit',
    );
    expect(zeit()).toBe('10.10.26 14:30');
  });
});

describe('Druck an Ort und Stelle (Pfeil am Drucken-Knopf)', () => {
  it('der Knopf druckt in der des Einsatzes, der Pfeil in einer anderen; danach zurück', async () => {
    let aufPapier: string | null = null;
    drucke.mockImplementation(() => {
      window.dispatchEvent(new Event('beforeprint'));
      aufPapier = zeit();
      window.dispatchEvent(new Event('afterprint'));
    });
    mitEinsatz(
      <>
        <DruckKnopf />
        <Zeit />
      </>,
    );
    // Am Schirm gilt das Gerät.
    expect(zeit()).toBe('10.10.26 14:30');
    const knopf = screen.getByRole('button', { name: 'Drucken / als PDF' });
    await waitFor(() => expect(knopf).toBeEnabled());

    await userEvent.click(knopf);
    await waitFor(() => expect(drucke).toHaveBeenCalledTimes(1));
    expect(aufPapier).toBe('101430okt26');

    await userEvent.click(screen.getByRole('button', { name: 'Schreibweise des Drucks' }));
    const menue = await screen.findByRole('menu');
    expect(
      within(menue)
        .getAllByRole('menuitem')
        .map((e) => e.textContent),
    ).toEqual(['Taktisch', 'Datum und Uhrzeit']);
    await userEvent.click(within(menue).getByRole('menuitem', { name: 'Datum und Uhrzeit' }));
    await waitFor(() => expect(drucke).toHaveBeenCalledTimes(2));
    // Das Gerät wählt hier zufällig dasselbe; die Wahl am Pfeil trägt es, nicht das Gerät.
    expect(aufPapier).toBe('10.10.26 14:30');

    act(() => setzeZeitdarstellung('taktisch'));
    await userEvent.click(screen.getByRole('button', { name: 'Schreibweise des Drucks' }));
    await userEvent.click(
      within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Datum und Uhrzeit' }),
    );
    await waitFor(() => expect(drucke).toHaveBeenCalledTimes(3));
    expect(aufPapier).toBe('10.10.26 14:30');

    // Nach dem Druck wieder die des Einsatzes, auch für Strg+P.
    act(() => {
      window.dispatchEvent(new Event('beforeprint'));
    });
    expect(zeit()).toBe('101430okt26');
    act(() => {
      window.dispatchEvent(new Event('afterprint'));
    });
  });

  it('die Hilfe druckt ohne Pfeil', () => {
    renderMitProviders(<DruckKnopf ohneOrganisation />);
    expect(screen.getByRole('button', { name: 'Drucken / als PDF' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Schreibweise des Drucks' })).toBeNull();
  });
});
