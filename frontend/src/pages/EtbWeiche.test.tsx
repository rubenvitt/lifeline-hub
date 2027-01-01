import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import EtbWeiche from './EtbWeiche';

vi.mock('../lebenslinie/etb/EtbSeite', () => ({ default: () => <p>Neues Tagebuch</p> }));

const RAHMEN = { gerippe: (): ReactNode => <p>Neues Gerippe</p>, handy: null };
const renderWeiche = (isNeu: boolean) =>
  render(
    <MemoryRouter initialEntries={['/einsaetze/7/etb?eintrag=4']}>
      <NeuerRahmenContext value={isNeu ? RAHMEN : null}>
        <EtbWeiche alt={<p>Altes Tagebuch</p>} />
      </NeuerRahmenContext>
    </MemoryRouter>,
  );

it('zeigt im alten Rahmen die alte Seite', () => {
  renderWeiche(false);
  expect(screen.getByText('Altes Tagebuch')).toBeInTheDocument();
  expect(screen.queryByText(/^Neues/)).toBeNull();
});

it('zeigt im neuen Rahmen erst das Gerippe, dann die neue Seite', async () => {
  renderWeiche(true);
  expect(screen.getByText('Neues Gerippe')).toBeInTheDocument();
  expect(await screen.findByText('Neues Tagebuch')).toBeInTheDocument();
  expect(screen.queryByText('Altes Tagebuch')).toBeNull();
});
