import { describe, expect, it, vi } from 'vitest';
import dayjs from 'dayjs';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderMitProviders } from '../../test/utils';
import AbschnittSicht, { spaltenMeta } from './AbschnittSicht';
import type { AbschnittSpalte } from './abschnittSpalten';
import type { EinheitenSpaltenKontext } from './einheitenSpalten';
import { testZeile } from './testZeile';

const staffel = testZeile({
  key: 'eh-11',
  art: 'einheit',
  einheitId: 11,
  bezeichnung: 'Rettungsstaffel',
  zusatz: 'Staffel',
  staerke: { fuehrer: 0, unterfuehrer: 0, mannschaft: 4, gesamt: 4 },
  children: [
    testZeile({
      key: 'ef-2',
      art: 'fahrzeug',
      bezeichnung: 'Rotkreuz Musterstadt 83-1',
      status: { ton: 'normal', wort: 'Am Einsatzort', code: 'S4' },
    }),
  ],
});

const spalte: AbschnittSpalte = {
  key: 'ab-1',
  abschnittId: 1,
  name: 'Sanitätsdienst',
  lagezustand: 'angespannt',
  karten: [{ key: 'eh-11', zeile: staffel, unter: 'Sanitätszug' }],
  einheiten: 1,
  kraefte: { fuehrer: 0, unterfuehrer: 0, mannschaft: 4, gesamt: 4 },
  fahrzeuge: 1,
};
const leer: AbschnittSpalte = {
  ...spalte,
  key: 'ab-2',
  abschnittId: 2,
  name: 'Logistik',
  lagezustand: null,
  karten: [],
  einheiten: 0,
  kraefte: null,
  fahrzeuge: 0,
};

const ctx = (teil: Partial<EinheitenSpaltenKontext> = {}): EinheitenSpaltenKontext => ({
  einsatzId: 1,
  auftraege: 'daten',
  rueckmeldung: { zustand: 'daten', jeZeile: new Map() },
  hinweise: new Map(),
  jetzt: dayjs(),
  sprungGesperrt: () => false,
  personalBekannt: true,
  ...teil,
});

describe('spaltenMeta', () => {
  it('Einheiten, Kräfte, Fahrzeuge; ohne Personal „—“ statt 0', () => {
    expect(spaltenMeta(spalte, true)).toBe('1 Einheit · 4 Kräfte · 1 Fahrzeug');
    expect(spaltenMeta(leer, true)).toBe('0 Einheiten · — Kräfte · 0 Fahrzeuge');
    expect(spaltenMeta(spalte, false)).toBe('1 Einheit · — Kräfte · 1 Fahrzeug');
  });
});

describe('AbschnittSicht', () => {
  it('je Abschnitt ein Paneel mit Kopfzahlen, Lagezustand und Karten', () => {
    renderMitProviders(
      <AbschnittSicht spalten={[spalte, leer]} ctx={ctx()} gewaehlt={null} onOeffne={vi.fn()} />,
    );
    const san = screen.getByRole('region', { name: 'Sanitätsdienst' });
    expect(san).toHaveTextContent('1 Einheit · 4 Kräfte · 1 Fahrzeug');
    expect(san).toHaveTextContent('angespannt');
    expect(within(san).getByText('Staffel · unter Sanitätszug')).toBeInTheDocument();
    expect(san.querySelector('[data-lfh="einheit-fahrzeuge"]')).toHaveTextContent('83-1');
    expect(screen.getByRole('region', { name: 'Logistik' })).toHaveTextContent('keine Einheit');
  });

  it('der Kopf eines Abschnitts führt auf ihn; ohne Recht steht der Name als Text (LLH-2275)', () => {
    const { unmount } = renderMitProviders(
      <AbschnittSicht spalten={[spalte]} ctx={ctx()} gewaehlt={null} onOeffne={vi.fn()} />,
    );
    expect(screen.getByRole('link', { name: 'Sanitätsdienst' })).toHaveAttribute(
      'href',
      '/einsaetze/1/einsatzabschnitte?abschnitt=1',
    );
    unmount();
    renderMitProviders(
      <AbschnittSicht
        spalten={[spalte]}
        ctx={ctx({ sprungGesperrt: (m) => m === 'einsatzabschnitte' })}
        gewaehlt={null}
        onOeffne={vi.fn()}
      />,
    );
    expect(screen.getByRole('region', { name: 'Sanitätsdienst' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Sanitätsdienst' })).toBeNull();
  });

  it('Klick auf die Karte und auf den Namen öffnen den Seitenblick', () => {
    const onOeffne = vi.fn();
    renderMitProviders(
      <AbschnittSicht spalten={[spalte]} ctx={ctx()} gewaehlt={null} onOeffne={onOeffne} />,
    );
    fireEvent.click(screen.getByText('Staffel · unter Sanitätszug'));
    expect(onOeffne).toHaveBeenLastCalledWith('eh-11');
    onOeffne.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Rettungsstaffel' }));
    expect(onOeffne).toHaveBeenCalledTimes(1);
    expect(onOeffne).toHaveBeenCalledWith('eh-11');
  });

  it('Kante in der Rolle des Hinweises, gewählte Karte hervorgehoben', () => {
    renderMitProviders(
      <AbschnittSicht
        spalten={[spalte]}
        ctx={ctx({
          hinweise: new Map([
            [
              'eh-11',
              [
                {
                  art: 'rueckmeldung_keine',
                  rolle: 'alarm',
                  text: 'Keine Rückmeldung',
                  mittelKey: null,
                },
              ],
            ],
          ]),
        })}
        gewaehlt="eh-11"
        onOeffne={vi.fn()}
      />,
    );
    const karte = document.querySelector('[data-lfh="abschnitt-karte"]')!;
    expect(karte).toHaveAttribute('data-ton', 'alarm');
    expect(karte).toHaveClass('zeile-hervorgehoben');
    expect(karte).toHaveTextContent('Keine Rückmeldung');
  });
});
