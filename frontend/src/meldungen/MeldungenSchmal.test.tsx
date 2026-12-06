import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { MeldungKennzahlZeile } from './MeldungenSchmal';

const ZAHLEN = { unbearbeitet: 2, in_arbeit: 1, alarmiert: 1, erledigt: 3 };

function zeile(ziele?: { unbearbeitet?: string; alarmiert?: string }, laedt = false) {
  render(
    <MemoryRouter>
      <MeldungKennzahlZeile kennzahlen={ZAHLEN} laedt={laedt} ziele={ziele} />
    </MemoryRouter>,
  );
  return screen.getByRole('group', { name: 'Meldungen in Zahlen' });
}

/** Schmale Fassung der Kennzahlen (LLH-2463): dieselben Ziele wie das Band. */
describe('MeldungKennzahlZeile — Ziele', () => {
  it('„unbearbeitet“ und „Bestätigung überfällig“ sind Links auf ihre Ziele', () => {
    const gruppe = zeile({ unbearbeitet: '/u', alarmiert: '/a' });
    expect(within(gruppe).getByRole('link', { name: '2 unbearbeitet' })).toHaveAttribute(
      'href',
      '/u',
    );
    expect(within(gruppe).getByRole('link', { name: '1 Bestätigung überfällig' })).toHaveAttribute(
      'href',
      '/a',
    );
    expect(within(gruppe).getAllByRole('link')).toHaveLength(2);
  });

  it('ohne Ziel bleibt der Teil reiner Text', () => {
    const gruppe = zeile({ alarmiert: '/a' });
    expect(within(gruppe).getAllByRole('link')).toHaveLength(1);
    expect(within(gruppe).getByText('unbearbeitet').closest('a')).toBeNull();
  });

  it('ohne Zahlen (laden) kein Link, auch wenn ein Ziel da ist', () => {
    const gruppe = zeile({ unbearbeitet: '/u', alarmiert: '/a' }, true);
    expect(within(gruppe).queryAllByRole('link')).toHaveLength(0);
  });
});
