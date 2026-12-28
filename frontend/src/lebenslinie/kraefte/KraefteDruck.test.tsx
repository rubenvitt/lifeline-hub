import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AbrufZustand } from '../../api/abrufZustand';
import { ladeModulFreigaben } from '../../api/einsaetze';
import type { Einheit, EinsatzAnzeige, EinsatzPersonal } from '../../api/types';
import { baueMeldebildRaster } from '../../kraefte/meldebildRaster';
import type { KraefteLage } from '../../kraefte/tafel/useKraefteLage';
import { freigabenFixture } from '../../test/fixtures';
import { renderMitProviders } from '../../test/utils';
import { KraefteDruck } from './KraefteDruck';

vi.mock('../../api/einsaetze', () => ({ ladeModulFreigaben: vi.fn() }));
vi.mock('../../api/organisation', () => ({
  ladeOrganisation: vi.fn(async () => ({ name: 'Rotkreuz Musterstadt', hat_logo: false })),
  orgLogoPfad: () => '/logo',
}));

const EINSATZ = { id: 7, bezeichnung: 'Übung Süd', einsatzart: 'uebung' } as EinsatzAnzeige;
const einheit = (id: number, name: string) =>
  ({
    id,
    name,
    abschnitt_id: null,
    ueber_einheit_id: null,
    sortier: id,
    personal_mitglieder: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    status: { quelle: 'ohne', verteilung: [] },
  }) as unknown as Einheit;
const person = (id: number, einheit_id: number) =>
  ({
    id,
    name: `Person ${id}`,
    einheit_id,
    fahrzeug_id: null,
    staerke_position: 'mannschaft',
  }) as EinsatzPersonal;

function renderDruck({
  namen = ['San-Zug', 'Betreuungsgruppe'],
  zustand = 'daten',
  personalBekannt = true,
}: { namen?: string[]; zustand?: AbrufZustand; personalBekannt?: boolean } = {}) {
  vi.mocked(ladeModulFreigaben).mockResolvedValue(freigabenFixture());
  const roh = {
    abschnitte: [],
    einheiten: namen.map((name, i) => einheit(i + 1, name)),
    personal: namen.length > 0 ? [person(1, 1), person(2, 1)] : [],
    fahrzeuge: [],
    material: [],
  };
  const lage = {
    roh,
    raster: baueMeldebildRaster({ ...roh, statusKatalog: [], auftraege: [] }),
    personalBekannt,
    periodenQuery: { data: [] },
    grenzwerteQuery: { data: undefined },
    einstufungen: null,
    jetztMs: Date.parse('2026-12-26T12:00:00Z'),
    auftraegeZustand: 'daten',
    rueckmeldungZustand: 'daten',
    rueckmeldungJeZeile: new Map(),
    periodenZustand: 'daten',
  } as unknown as KraefteLage;
  renderMitProviders(
    <KraefteDruck
      einsatz={EINSATZ}
      lage={lage}
      zustand={zustand}
      staerke={{ fuehrer: 0, unterfuehrer: 0, mannschaft: 2 }}
      standMs={Date.parse('2026-12-26T12:00:00Z')}
      zeit={(utc) => utc}
    />,
  );
}
const kopf = () => document.querySelector('[data-lfh="druckkopf"]')!;
const blatt = () => document.querySelector<HTMLElement>('[data-lfh="meldeblatt-druck"]')!;

describe('KraefteDruck', () => {
  it('trägt Einsatz, Stand und Umfang im Kopf und jede Einheit auf dem Blatt', () => {
    renderDruck();
    expect(kopf()).toHaveTextContent('Übung Süd');
    // 12:00 UTC in der Zeitzone des Einsatzes.
    expect(kopf()).toHaveTextContent('261300dez26');
    expect(kopf()).toHaveTextContent('2 Einheiten · Stärke 0/0/2//2');
    expect(within(blatt()).getByText('San-Zug')).toBeInTheDocument();
    expect(within(blatt()).getByText('Betreuungsgruppe')).toBeInTheDocument();
  });

  it('zählt eine Einheit als eine und behauptet ohne Personal keine Stärke', () => {
    renderDruck({ namen: ['San-Zug'], personalBekannt: false });
    expect(kopf()).toHaveTextContent('1 Einheit · Stärke —');
  });

  it.each([
    ['fehler', 'Einheiten: nicht geladen'],
    ['gesperrt', 'Einheiten: keine Freigabe'],
  ] as const)('druckt bei unbekannten Einheiten (%s) den Grund, nie „0 Einheiten“', (z, grund) => {
    renderDruck({ namen: [], zustand: z });
    expect(kopf()).toHaveTextContent('Umfang');
    expect(kopf()).not.toHaveTextContent('Einheit');
    expect(blatt()).toHaveTextContent(grund);
    expect(screen.queryByText('Noch keine Einheit im Einsatz.')).toBeNull();
  });

  it('sagt, wenn noch keine Einheit im Einsatz ist', () => {
    renderDruck({ namen: [] });
    expect(kopf()).toHaveTextContent('0 Einheiten');
    expect(blatt()).toHaveTextContent('Noch keine Einheit im Einsatz.');
  });
});
