import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import dayjs from 'dayjs';
import { describe, expect, it, vi } from 'vitest';
import { renderMitProviders } from '../../test/utils';
import { testZeile } from '../meldebild/testZeile';
import { OHNE_EINHEIT_SCHLUESSEL, type RasterZeile } from '../meldebildRaster';
import type { FrageTreffer } from './fragen';
import KraefteTafel, { type ErwartetKontext, type TafelKontext } from './KraefteTafel';
import { baueTafel, type TafelAbschnitt } from './tafelKern';

const st = (f: number, uf: number, m: number) => ({
  fuehrer: f,
  unterfuehrer: uf,
  mannschaft: m,
  gesamt: f + uf + m,
});

const person = (id: number, name: string, fuehrer = false) =>
  testZeile({
    key: `ep-${id}`,
    art: 'person',
    mittelId: id,
    bezeichnung: name,
    person: { isFuehrer: fuehrer } as RasterZeile['person'],
  });

const fahrzeug = (id: number, name: string, besatzung: RasterZeile[]) =>
  testZeile({
    key: `ef-${id}`,
    art: 'fahrzeug',
    mittelId: id,
    bezeichnung: name,
    children: besatzung,
  });

const eh = (id: number, extra: Partial<RasterZeile> = {}) =>
  testZeile({
    key: `eh-${id}`,
    art: 'einheit',
    einheitId: id,
    bezeichnung: `Einheit ${id}`,
    ...extra,
  });

const ABSCHNITTE: TafelAbschnitt[] = [
  { id: 1, name: 'Nord', sortier: 1 },
  { id: 2, name: 'Süd', sortier: 2 },
  { id: 3, name: 'Hafen', sortier: 1, ueber_abschnitt_id: 2 },
];

const raster: RasterZeile[] = [
  eh(10, {
    staerke: st(1, 0, 2),
    children: [
      fahrzeug(100, 'Rotkreuz Musterstadt 83-1', [
        person(1, 'Lena Beispiel', true),
        person(2, 'Max Muster'),
      ]),
      eh(11, { bezeichnung: 'Trupp 11' }),
    ],
  }),
  eh(20, { abgestelltAus: 'Einheit 10' }),
  eh(30, { isNichtUebernommen: true }),
  testZeile({
    key: OHNE_EINHEIT_SCHLUESSEL,
    art: 'einheit',
    children: [person(5, 'Frei Person')],
  }),
];

const tafel = baueTafel(raster, ABSCHNITTE, (id) => (id === 10 ? 1 : id === 20 ? 3 : null));

function ctx(teil: Partial<TafelKontext> = {}): TafelKontext {
  return {
    einsatzId: 1,
    auftraege: 'daten',
    rueckmeldung: { zustand: 'daten', jeZeile: new Map() },
    hinweise: new Map(),
    jetzt: dayjs('2026-12-09T10:00:00Z'),
    sprungGesperrt: () => false,
    personalBekannt: true,
    abloesung: () => null,
    menue: () => [{ key: 'ansehen', label: 'Ansehen' }],
    onMenue: () => {},
    onOeffne: () => {},
    ...teil,
  };
}

const erwartet: ErwartetKontext = {
  zustand: 'daten',
  zeilen: [],
  sperre: null,
  onBuchen: () => {},
};

function zeige(
  teil: { c?: Partial<TafelKontext>; treffer?: FrageTreffer | null; form?: 'voll' | 'tablet' } = {},
) {
  return renderMitProviders(
    <KraefteTafel
      form={teil.form}
      tafel={tafel}
      erwartet={erwartet}
      ctx={ctx(teil.c)}
      treffer={teil.treffer ?? null}
    />,
  );
}

const karte = (key: string) =>
  document.querySelector<HTMLElement>(`[data-lfh="tafel-karte"][data-key="${key}"]`)!;

describe('KraefteTafel (LLH-2540)', () => {
  it('zeigt „Ohne Abschnitt“ vorn, dann je Abschnitt eine Spalte, Unterabschnitte als Zwischenkopf', () => {
    zeige();
    const spalten = [...document.querySelectorAll<HTMLElement>('[data-lfh="tafel-spalte"]')];
    expect(spalten.map((s) => s.dataset.key)).toEqual(['sp-ohne', 'sp-1', 'sp-2']);
    expect(within(spalten[2]).getByText('Hafen')).toBeInTheDocument();
    expect(within(spalten[2]).getByText('aus Einheit 10')).toBeInTheDocument();
    expect(within(spalten[0]).getByText(/Nicht übernommen/)).toBeInTheDocument();
    expect(within(spalten[0]).getByText('Nicht eingeteilt')).toBeInTheDocument();
  });

  it('zeigt auf der Karte Stärke, Fahrzeug mit Besatzung als Kurzname samt EF und die Untereinheit eingerückt', () => {
    zeige();
    const k = karte('eh-10');
    expect(within(k).getAllByText('1/0/2//3')[0]).toBeInTheDocument();
    expect(within(k).getByText('Beispiel L.')).toBeInTheDocument();
    expect(within(k).getByText(/EF/)).toBeInTheDocument();
    expect(within(k).getByText('Muster M.')).toBeInTheDocument();
    expect(karte('eh-11')).toHaveAttribute('data-tiefe', '1');
    expect(k.contains(karte('eh-11'))).toBe(true);
  });

  it('nennt eine Person in Pause gedämpft „Pause“, nicht „ausgefallen“ (LLH-2372)', () => {
    const r = [
      eh(40, {
        children: [
          testZeile({ ...person(41, 'Clara Ruhe'), pause: true }),
          testZeile({ ...person(42, 'Bert Lang'), ausfall: true }),
        ],
      }),
    ];
    renderMitProviders(
      <KraefteTafel
        tafel={baueTafel(r, ABSCHNITTE, () => 1)}
        erwartet={erwartet}
        ctx={ctx()}
        treffer={null}
      />,
    );
    const k = karte('eh-40');
    expect(within(k).getAllByText(/ausgefallen/)).toHaveLength(1);
    expect(within(k).getByText('Pause')).toBeInTheDocument();
  });

  it('zeigt ohne Personal weder Namen noch Stärke', () => {
    zeige({ c: { personalBekannt: false } });
    expect(screen.queryByText('Beispiel L.')).not.toBeInTheDocument();
    expect(within(karte('eh-10')).queryByText('1/0/2//3')).not.toBeInTheDocument();
    expect(document.querySelector('[data-lfh="tafel-person-frei"]')).toBeNull();
  });

  it('dämpft bei einer Frage, was nicht trifft, ohne etwas auszublenden (Prüfliste 12)', () => {
    zeige({
      treffer: {
        einheitIds: new Set([20]),
        personalIds: new Set([5]),
        nachforderungIds: new Set(),
        mittelKeys: new Set(),
      },
    });
    expect(karte('eh-20')).toHaveAttribute('data-treffer', 'true');
    expect(karte('eh-20')).not.toHaveAttribute('data-gedaempft');
    expect(karte('eh-10')).toHaveAttribute('data-gedaempft', 'true');
    expect(karte('eh-10')).toBeVisible();
    const frei = document.querySelector('[data-lfh="tafel-person-frei"]')!;
    expect(frei).toHaveAttribute('data-treffer', 'true');
  });

  it('hält eine Obereinheit hell, wenn eine ihrer Personen trifft', () => {
    zeige({
      treffer: {
        einheitIds: new Set(),
        personalIds: new Set([2]),
        nachforderungIds: new Set(),
        mittelKeys: new Set(),
      },
    });
    expect(karte('eh-10')).not.toHaveAttribute('data-gedaempft');
    expect(screen.getByText('Muster M.').closest('[data-lfh="tafel-person"]')).toHaveAttribute(
      'data-treffer',
      'true',
    );
  });

  it('„Nicht eingeteilt“ trägt den Ausfall seiner Mittel mit Ausweg; Material trifft wie sie (LLH-2460, LLH-2609)', async () => {
    const onOeffne = vi.fn();
    const hinweise = new Map([
      [
        OHNE_EINHEIT_SCHLUESSEL,
        [
          {
            art: 'ausfall_fahrzeug' as const,
            rolle: 'alarm' as const,
            text: '85-2 nicht einsatzbereit',
            mittelKey: 'ef-8',
          },
          {
            art: 'material' as const,
            rolle: 'achtung' as const,
            text: 'Material: Trage, defekt',
            mittelKey: 'em-3',
          },
          {
            art: 'material' as const,
            rolle: 'achtung' as const,
            text: 'Material: Decke, verbraucht',
            mittelKey: 'em-4',
          },
        ],
      ],
    ]);
    zeige({
      c: { hinweise, onOeffne, sprungGesperrt: (m) => m === 'material' },
      treffer: {
        einheitIds: new Set(),
        personalIds: new Set(),
        nachforderungIds: new Set(),
        mittelKeys: new Set(['ef-8', 'em-3']),
      },
    });
    const block = document.querySelector<HTMLElement>(
      '[data-lfh="tafel-nicht-eingeteilt-hinweise"]',
    )!;
    expect(block).toHaveAttribute('data-ton', 'alarm');
    const [fz, mat, anderes] = within(block).getAllByRole('listitem');
    expect(fz).toHaveAttribute('data-treffer', 'true');
    expect(mat).toHaveAttribute('data-treffer', 'true');
    expect(mat).not.toHaveAttribute('data-gedaempft');
    // Material ohne Treffer dämpft wie jeder andere Hinweis; die Ausnahme aus LLH-2460 ist weg.
    expect(anderes).toHaveAttribute('data-gedaempft', 'true');
    // Ohne Freigabe der Materialliste kein Ausweg.
    expect(within(mat).queryByRole('button')).toBeNull();
    await userEvent.click(within(fz).getByRole('button', { name: /ansehen/ }));
    expect(onOeffne).toHaveBeenCalledWith(OHNE_EINHEIT_SCHLUESSEL, 'ef-8');
  });

  it('öffnet die Einheit über den Namen und eine freie Person mit ihrem Schlüssel', async () => {
    const onOeffne = vi.fn();
    zeige({ c: { onOeffne } });
    await userEvent.click(within(karte('eh-20')).getByRole('button', { name: 'Einheit 20' }));
    expect(onOeffne).toHaveBeenCalledWith('eh-20');
    await userEvent.click(screen.getByRole('button', { name: /Frei Person/ }));
    expect(onOeffne).toHaveBeenCalledWith(OHNE_EINHEIT_SCHLUESSEL, 'ep-5');
  });

  it('schreibt jeden Hinweis als Wort mit Ausweg (Prüfliste 6, LLH-2274)', async () => {
    const onRueckmeldung = vi.fn();
    zeige({
      c: {
        onRueckmeldung,
        hinweise: new Map([
          [
            'eh-20',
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
      },
    });
    const k = karte('eh-20');
    expect(k).toHaveAttribute('data-ton', 'alarm');
    expect(within(k).getByText('Keine Rückmeldung')).toBeInTheDocument();
    await userEvent.click(within(k).getByRole('button', { name: 'Rückmeldung erfassen' }));
    expect(onRueckmeldung).toHaveBeenCalledWith(expect.objectContaining({ key: 'eh-20' }));
  });

  it('rollt in sich und hält den Spaltenkopf oben (Prüfliste 13)', () => {
    zeige();
    const region = screen.getByRole('region', { name: 'Tafel nach Abschnitten' });
    expect(region.style.overflow).toBe('auto');
    expect(region.style.scrollPaddingBlockStart).not.toBe('');
    const kopf = region.querySelector<HTMLElement>('[data-lfh="tafel-spaltenkopf"]')!;
    expect(kopf.style.position).toBe('sticky');
  });
});

describe('KraefteTafel am Tablet (LLH-2544)', () => {
  it('rastet die Spalten ein und setzt je Spalte einen Strich der Seitenmarke, der zur Spalte rollt', async () => {
    zeige({ form: 'tablet' });
    const flaeche = document.querySelector<HTMLElement>('[data-lfh="kraefte-tafel"]')!;
    expect(flaeche.style.scrollSnapType).toBe('x mandatory');
    const spalten = [...document.querySelectorAll<HTMLElement>('[data-lfh="tafel-spalte"]')];
    expect(spalten.every((s) => s.style.scrollSnapAlign === 'start')).toBe(true);
    const marke = screen.getByRole('navigation', { name: 'Spalten der Tafel' });
    const striche = within(marke).getAllByRole('button');
    expect(striche.map((b) => b.getAttribute('aria-label'))).toEqual([
      'Spalte Ohne Abschnitt, 1 von 3',
      'Spalte Nord, 2 von 3',
      'Spalte Süd, 3 von 3',
    ]);
    const rolle = vi.fn();
    flaeche.scrollTo = rolle as unknown as typeof flaeche.scrollTo;
    await userEvent.click(striche[2]);
    expect(rolle).toHaveBeenCalledWith(expect.objectContaining({ left: expect.any(Number) }));
  });

  it('zeigt am Fükw keine Seitenmarke und rastet nicht ein', () => {
    zeige();
    expect(screen.queryByRole('navigation', { name: 'Spalten der Tafel' })).toBeNull();
    const flaeche = document.querySelector<HTMLElement>('[data-lfh="kraefte-tafel"]')!;
    expect(flaeche.style.scrollSnapType).toBe('');
  });
});
