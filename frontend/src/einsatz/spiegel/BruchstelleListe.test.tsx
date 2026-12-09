import { http, HttpResponse } from 'msw';
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { BruchErfassung } from '../../api/types';
import { einsatzFixture } from '../../test/fixtures';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import BruchstelleListe from './BruchstelleListe';

/**
 * Nicht übernommene Erfassungen am Spiegel (LLH-1646). „Als Antrag stellen“ ist eine Erfassung im
 * Modul der Antragsart: der Server fordert dort das Erfassungsrecht (LLH-2525,
 * `bruchstelle_stellen`, `modul_des_antrags`).
 */

const SPIEGEL = {
  gegenstelle: 'ELW 1',
  beendet: false,
  antraege_ausstehend: 0,
  antraege_abgelehnt: 0,
  bruchstelle: 3,
};

const zeile = (id: number, antrag_art: string, kurz: string): BruchErfassung =>
  ({
    id,
    antrag_art,
    folgen: 0,
    folgen_offen: 0,
    gesichert_at: '2026-12-08 10:00:00',
    kategorie: antrag_art === 'etb' ? 'etb' : 'personen',
    nachgereicht: false,
    tabelle: 'x',
    verborgen: false,
    kurz,
  }) as BruchErfassung;

const LISTE = [
  zeile(1, 'etb', 'Lage Nord'),
  zeile(2, 'meldung', 'Wasser steigt'),
  zeile(3, 'person', 'R-004'),
];

function rendern(meine_rechte: string[]) {
  server.use(http.get('/api/incidents/1/breaks', () => HttpResponse.json(LISTE)));
  renderMitProviders(
    <BruchstelleListe einsatz={einsatzFixture({ id: 1, spiegel: SPIEGEL, meine_rechte })} />,
  );
}

const zeileVon = async (text: string) =>
  (await screen.findByText(text)).closest('[data-lfh="spiegel-bruch"]') as HTMLElement;

describe('BruchstelleListe — Erfassungsrecht je Antragsart (LLH-2525)', () => {
  it('eigene Rolle nur mit Personen: nur die Person ist stellbar, kein „Alle stellen“', async () => {
    rendern(['module:personen:write']);
    const person = await zeileVon('R-004');
    expect(within(person).getByRole('button', { name: 'Als Antrag stellen' })).toBeInTheDocument();
    for (const text of ['Lage Nord', 'Wasser steigt']) {
      expect(
        within(await zeileVon(text)).queryByRole('button', { name: 'Als Antrag stellen' }),
      ).toBeNull();
    }
    expect(screen.queryByRole('button', { name: 'Alle stellen' })).toBeNull();
  });

  it('mit Erfassungsrecht im ETB: zwei stellbar, „Alle stellen“ steht', async () => {
    rendern(['module:personen:write', 'module:etb:record']);
    expect(await screen.findByRole('button', { name: 'Alle stellen' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Als Antrag stellen' })).toHaveLength(2);
    expect(
      within(await zeileVon('Wasser steigt')).queryByRole('button', {
        name: 'Als Antrag stellen',
      }),
    ).toBeNull();
  });
});
