import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderMitProviders } from '../../test/utils';
import AufmerksamkeitPaneel from './AufmerksamkeitPaneel';
import type { HinweisEintrag } from './hinweise';

const eintrag = (id: number, teil: Partial<HinweisEintrag> = {}): HinweisEintrag => ({
  einheitId: id,
  einheitKey: `eh-${id}`,
  einheit: `Einheit ${id}`,
  art: 'ausfall_fahrzeug',
  rolle: 'alarm',
  text: `KTW 85-${id} nicht einsatzbereit`,
  mittelKey: `ef-${id}`,
  ...teil,
});

describe('AufmerksamkeitPaneel', () => {
  it('ohne Eintrag: nichts', () => {
    const { container } = renderMitProviders(
      <AufmerksamkeitPaneel eintraege={[]} onWahl={() => undefined} onAlle={() => undefined} />,
    );
    expect(container.querySelector('[data-lfh="kraefte-aufmerksamkeit"]')).toBeNull();
  });

  it('je Eintrag Einheit und Text, Rolle als Ton; Klick wählt Einheit und Mittel', () => {
    const onWahl = vi.fn();
    renderMitProviders(
      <AufmerksamkeitPaneel
        eintraege={[
          eintrag(1),
          eintrag(2, { art: 'material', rolle: 'achtung', text: 'Material: Rucksack, defekt' }),
        ]}
        onWahl={onWahl}
        onAlle={() => undefined}
      />,
    );
    const region = screen.getByRole('region', { name: 'Braucht Aufmerksamkeit' });
    const knoepfe = region.querySelectorAll('[data-lfh="aufmerksamkeit-eintrag"]');
    expect(knoepfe).toHaveLength(2);
    expect(knoepfe[0]).toHaveTextContent('Einheit 1KTW 85-1 nicht einsatzbereit');
    expect(knoepfe[0]).toHaveAttribute('data-ton', 'alarm');
    expect(knoepfe[1]).toHaveAttribute('data-ton', 'achtung');
    fireEvent.click(knoepfe[0]);
    expect(onWahl).toHaveBeenCalledWith(1, 'ef-1');
  });

  it('ab sieben Einträgen sechs sichtbar und „alle n zeigen“', () => {
    const onAlle = vi.fn();
    renderMitProviders(
      <AufmerksamkeitPaneel
        eintraege={[1, 2, 3, 4, 5, 6, 7, 8].map((i) => eintrag(i))}
        onWahl={() => undefined}
        onAlle={onAlle}
      />,
    );
    expect(document.querySelectorAll('[data-lfh="aufmerksamkeit-eintrag"]')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'alle 8 zeigen' }));
    expect(onAlle).toHaveBeenCalled();
  });

  it('genau sechs: kein Bündeln', () => {
    renderMitProviders(
      <AufmerksamkeitPaneel
        eintraege={[1, 2, 3, 4, 5, 6].map((i) => eintrag(i))}
        onWahl={() => undefined}
        onAlle={() => undefined}
      />,
    );
    expect(screen.queryByRole('button', { name: /alle \d+ zeigen/ })).toBeNull();
  });
});

describe('AufmerksamkeitPaneel im Halten (LLH-2246)', () => {
  const paneel = () => document.querySelector<HTMLElement>('[data-lfh="kraefte-aufmerksamkeit"]');
  const zeilen = () =>
    [...document.querySelectorAll<HTMLElement>('[data-lfh="aufmerksamkeit-eintrag"]')].map(
      (e) => e.textContent,
    );
  const freie = () => [
    ...document.querySelectorAll<HTMLElement>('[data-lfh="aufmerksamkeit-frei"]'),
  ];
  const mit = (eintraege: HinweisEintrag[], halten: boolean) => (
    <AufmerksamkeitPaneel
      eintraege={eintraege}
      halten={halten}
      onWahl={() => undefined}
      onAlle={() => undefined}
    />
  );

  it('ein neuer Eintrag wartet, der Kopf zählt ihn', () => {
    const { rerender } = renderMitProviders(mit([eintrag(1), eintrag(2)], true));
    rerender(mit([eintrag(1), eintrag(2), eintrag(3)], true));
    expect(zeilen()).toHaveLength(2);
    expect(paneel()).toHaveTextContent('3 · 1 neu');
  });

  it('Erledigtes hinterlässt eine leere Zeile', () => {
    const { rerender } = renderMitProviders(mit([eintrag(1), eintrag(2)], true));
    rerender(mit([eintrag(2)], true));
    expect(zeilen()).toEqual(['Einheit 2KTW 85-2 nicht einsatzbereit']);
    expect(freie()).toHaveLength(1);
    expect(freie()[0]).toHaveAttribute('aria-hidden', 'true');
    expect(freie()[0].textContent?.trim()).toBe('');
    expect(freie()[0].querySelector('button')).toBeNull();
  });

  it('alles erledigt: das Paneel bleibt stehen', () => {
    const { rerender } = renderMitProviders(mit([eintrag(1)], true));
    rerender(mit([], true));
    expect(paneel()).not.toBeNull();
    expect(freie()).toHaveLength(1);
  });

  it('war beim Halten nichts da, bleibt es weg', () => {
    const { rerender } = renderMitProviders(mit([], true));
    rerender(mit([eintrag(1)], true));
    expect(paneel()).toBeNull();
  });

  it('die Freigabe zeigt den frischen Stand', () => {
    const { rerender } = renderMitProviders(mit([eintrag(1), eintrag(2)], true));
    rerender(mit([eintrag(1), eintrag(2), eintrag(3)], true));
    rerender(mit([eintrag(1), eintrag(2), eintrag(3)], false));
    expect(zeilen()).toHaveLength(3);
    expect(paneel()).not.toHaveTextContent('neu');
  });
});
