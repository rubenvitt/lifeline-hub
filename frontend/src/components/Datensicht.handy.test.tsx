import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import Datensicht, { spaltenFuer } from './Datensicht';

/** Die Werkzeugzeile der `Datensicht` am Handy im neuen Rahmen: Suche und „Filter“ (nj8658vv). */

interface Tier {
  id: number;
  ort: string;
  spezies: 'hund' | 'katze';
}
const DATEN: Tier[] = [
  { id: 1, ort: 'Deich', spezies: 'hund' },
  { id: 2, ort: 'Ufer', spezies: 'katze' },
  { id: 3, ort: 'Wald', spezies: 'hund' },
];
const spalten = spaltenFuer<Tier>()([
  {
    key: 'ort',
    title: 'Ort',
    dataIndex: 'ort',
    immerSichtbar: true,
    sortWert: (t) => t.ort,
    suchText: (t) => t.ort,
  },
  {
    key: 'spezies',
    title: 'Spezies',
    dataIndex: 'spezies',
    filter: {
      werte: [
        { text: 'Hund', value: 'hund' },
        { text: 'Katze', value: 'katze' },
      ],
      trifft: (t, w) => t.spezies === w,
    },
  },
]);
type Key = (typeof spalten)[number]['key'];
type Props = Parameters<typeof Datensicht<Tier, Key>>[0];

const gedaechtnis = (start: object = {}): Props['gedaechtnis'] => ({
  start: { sortierung: { spalte: 'ort', richtung: 'auf' }, filter: {}, suche: '', ...start },
  spaltenStart: null,
  vorgabe: { spalte: 'ort', richtung: 'auf' },
  melde: vi.fn(),
  meldeSpalten: vi.fn(),
});

function render(props: Partial<Props> = {}, isHandy = true) {
  const ui = (mehr: Partial<Props>, kopf: ReactNode = null) => (
    <CommandPaletteProvider>
      <NeuerRahmenContext
        value={{
          gerippe: () => null,
          handy: isHandy ? { hauptPlatz: null, titel: 'Tiere' } : null,
        }}
      >
        {kopf}
        <Datensicht<Tier, Key>
          bezeichnung="Tiere"
          mehrzahl="Tieren"
          spalten={spalten}
          daten={DATEN}
          zeilenSchluessel="id"
          karte={{
            art: 'plan',
            titel: { spalte: 'ort' },
            sekundaer: ['spezies'],
            aktion: { etikett: 'Melden', onKlick: vi.fn() },
          }}
          suche={{ platzhalter: 'Ort' }}
          gedaechtnis={gedaechtnis()}
          {...props}
          {...mehr}
        />
      </NeuerRahmenContext>
    </CommandPaletteProvider>
  );
  const { rerender } = renderMitProviders(ui({}));
  return { rerender: (mehr: Partial<Props>) => rerender(ui(mehr)) };
}

const leiste = () => screen.getByRole('group', { name: 'Filter zu Tiere' });
const filter = () => screen.getByRole('button', { name: /^Filter/ });
const gesetzt = () => screen.getByRole('group', { name: 'Gesetzte Filter' });

beforeEach(() => setzeViewportBreite(390));

describe('Datensicht am Handy im neuen Rahmen', () => {
  it('zeigt Suche und „Filter“, Sortieren und Filterfelder erst offen', async () => {
    render({ wahlen: <button type="button">Gruppieren</button> });
    expect(within(leiste()).getByRole('searchbox')).toBeVisible();
    expect(filter()).toHaveAccessibleName('Filter');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gruppieren' })).toBeNull();
    await userEvent.click(filter());
    expect(screen.getByRole('combobox', { name: 'Sortieren' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Spezies' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gruppieren' })).toBeVisible();
  });

  it('nennt Filter und Sortierung als Text, auch frisch aus dem Gedächtnis', async () => {
    render({
      gedaechtnis: gedaechtnis({
        filter: { spezies: ['hund'] },
        sortierung: { spalte: 'ort', richtung: 'ab' },
      }),
    });
    // Gezählt wird nur, was Zeilen verbirgt, nicht die Sortierung.
    expect(filter()).toHaveAccessibleName('Filter (1)');
    expect(within(gesetzt()).getByRole('status')).toHaveTextContent('2 von 3 Tieren');
    // Der Text ersetzt Band und Knöpfe von Filterhinweis und Filterleiste.
    expect(document.querySelector('[data-lfh="datensicht-einschraenkung"]')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Spezies: Hund aufheben' }));
    expect(screen.getByText('Ufer')).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Sortiert: Ort, absteigend aufheben' }),
    );
    expect(filter()).toHaveAccessibleName('Filter');
    expect(screen.queryByRole('group', { name: 'Gesetzte Filter' })).toBeNull();
    expect(filter()).toHaveFocus();
  });

  it('leert die Suche mit einem Druck', async () => {
    render();
    await userEvent.type(screen.getByRole('searchbox'), 'Wald');
    expect(within(gesetzt()).getByRole('status')).toHaveTextContent('1 von 3 Tieren');
    await userEvent.click(screen.getByRole('button', { name: 'Suche leeren' }));
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByText('Deich')).toBeVisible();
  });

  it('beim Drehen in die Tabelle behält die Suche Text und Fokus', async () => {
    const { rerender } = render();
    const feld = screen.getByRole('searchbox');
    await userEvent.type(feld, 'Wa');
    setzeViewportBreite(844);
    rerender({});
    expect((await screen.findAllByRole('table')).length).toBeGreaterThan(0);
    expect(screen.getByRole('searchbox')).toBe(feld);
    expect(feld).toHaveValue('Wa');
    expect(feld).toHaveFocus();
  });

  it('steuert die Seite, steht hier keine Taste, der Text aber schon; die Zahl zählt nur Filter', async () => {
    const onFilterZahl = vi.fn();
    const onAufheben = vi.fn();
    render({
      wahlenVerborgen: true,
      onFilterZahl,
      gedaechtnis: gedaechtnis({
        sortierung: { spalte: 'ort', richtung: 'ab' },
        filter: { spezies: ['hund'] },
      }),
      gesetzt: [{ text: 'Status: Vermisst', onAufheben }],
    });
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(gesetzt()).toHaveTextContent('Status: Vermisst');
    expect(gesetzt()).toHaveTextContent('Sortiert: Ort, absteigend');
    // Die eigenen Wahlen der Seite zählt die Seite.
    await waitFor(() => expect(onFilterZahl).toHaveBeenLastCalledWith(1));
    await userEvent.click(screen.getByRole('button', { name: 'Status: Vermisst aufheben' }));
    expect(onAufheben).toHaveBeenCalledOnce();
  });

  it('ohne Suche und mit der Taste der Seite steht keine leere Zeile, der Banner schwebt', async () => {
    const { rerender } = render({
      suche: undefined,
      gedaechtnis: undefined,
      wahlenVerborgen: true,
    });
    const zeile = () => document.querySelector('[data-lfh="datensicht-werkzeuge"]');
    expect(zeile()).toHaveAttribute('data-schwebend');
    // Fokus in der Liste hält den Zufluss an; der Banner darf dann nichts verschieben.
    const knopf = screen.getAllByRole('button', { name: 'Melden' })[0];
    knopf.focus();
    rerender({
      suche: undefined,
      gedaechtnis: undefined,
      wahlenVerborgen: true,
      daten: [...DATEN, { id: 4, ort: 'Hafen', spezies: 'hund' }],
    });
    const banner = await screen.findByRole('button', { name: /1 neuer Eintrag|1 neue/ });
    expect(banner.closest('[data-lfh="datensicht-banner-pille"]')).not.toBeNull();
    expect(zeile()).toHaveAttribute('data-schwebend');
    // Offen steht die Zeile mit den Wahlen da.
    rerender({ suche: undefined, gedaechtnis: undefined, wahlenVerborgen: false });
    expect(zeile()).not.toHaveAttribute('data-schwebend');
    expect(screen.getByRole('combobox', { name: 'Sortieren' })).toBeInTheDocument();
  });

  it('der Gruppenkopf hält die Zeilenhöhe der Liste, damit die erste Karte hoch steht', () => {
    render({ gruppen: { schluessel: (t) => t.spezies, etikett: (w) => w, unterEbene: 2 } });
    const text = [...document.querySelectorAll<HTMLElement>('h3 > .ant-typography')];
    expect(text.length).toBeGreaterThan(0);
    for (const t of text) {
      expect(t.style.lineHeight).toBe('inherit');
      expect(t.parentElement!.style.lineHeight).toBe('1.25');
    }
  });

  it('„Spalten“ allein bleibt in der Zeile stehen', () => {
    setzeViewportBreite(844);
    render({ suche: undefined });
    expect(screen.getByRole('button', { name: /Spalten/ })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Filter$/ })).toBeNull();
  });
});

describe('Datensicht ohne Handy-Rahmen', () => {
  it('zeigt am schmalen Schirm alles wie bisher, die Wahlen der Seite vor der Suche', () => {
    render({ wahlen: <button type="button">Gruppieren</button> }, false);
    const zeile = document.querySelector('[data-lfh="datensicht-werkzeuge"]')!;
    expect(zeile).not.toHaveAttribute('role');
    expect(zeile.firstElementChild).toHaveTextContent('Gruppieren');
    expect(screen.getByRole('combobox', { name: 'Sortieren' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
  });
});
