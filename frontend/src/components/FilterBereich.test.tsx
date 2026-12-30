import { useRef, useState, type ReactNode } from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NeuerRahmenContext } from '../einsatz/neuerRahmen';
import { renderMitProviders } from '../test/utils';
import FilterBereich, { type FilterBereichProps } from './FilterBereich';

/** Eine Taste „Filter“ am Handy im neuen Rahmen (nj8658vv). */

function Rahmen({ isHandy, children }: { isHandy: boolean; children: ReactNode }) {
  return (
    <NeuerRahmenContext
      value={{ gerippe: () => null, handy: isHandy ? { hauptPlatz: null, titel: 'Tiere' } : null }}
    >
      {children}
    </NeuerRahmenContext>
  );
}

const suche = <input type="search" aria-label="Suche in Tiere" />;
const wahlen = (
  <>
    <button type="button">Sortieren</button>
    <button type="button">Spezies</button>
  </>
);

function render(isHandy: boolean, props: Partial<FilterBereichProps> = {}) {
  const ui = (handy: boolean, mehr: Partial<FilterBereichProps> = {}) => (
    <Rahmen isHandy={handy}>
      <FilterBereich name="Filter zu Tiere" suche={suche} gesetzt={[]} {...props} {...mehr}>
        {props.children === undefined ? wahlen : props.children}
      </FilterBereich>
    </Rahmen>
  );
  const { rerender, container } = renderMitProviders(ui(isHandy));
  return {
    container,
    rerender: (handy: boolean, mehr?: Partial<FilterBereichProps>) => rerender(ui(handy, mehr)),
  };
}

const feld = () => screen.getByRole('searchbox');
const filter = () => screen.getByRole('button', { name: /^Filter/ });

describe('FilterBereich ohne Handy-Rahmen', () => {
  it('hält alles in einem Behälter, in fester Folge und ohne eigene Zutat', () => {
    const { container } = render(false, {
      className: 'leiste',
      davor: <i>davor</i>,
      danach: <i>danach</i>,
      gesetzt: [{ text: 'Spezies: Hund', onAufheben: vi.fn() }],
      stand: '3 von 12',
    });
    const leiste = container.querySelector('.leiste')!;
    expect(leiste.getAttributeNames()).toEqual(['class']);
    expect([...leiste.children].map((e) => e.textContent || e.tagName)).toEqual([
      'davor',
      'INPUT',
      'Sortieren',
      'Spezies',
      'danach',
    ]);
  });

  it('bleibt mit `rolle="search"` in beiden Rahmen ein Suchbereich mit seinem Namen', () => {
    const { rerender } = render(false, { rolle: 'search' });
    expect(screen.getByRole('search', { name: 'Filter zu Tiere' })).toContainElement(feld());
    rerender(true);
    expect(screen.getByRole('search', { name: 'Filter zu Tiere' })).toContainElement(feld());
  });
});

describe('FilterBereich am Handy im neuen Rahmen', () => {
  it('zeigt Suche und „Filter“, die Wahlen erst nach dem Druck', async () => {
    render(true);
    expect(screen.getByRole('group', { name: 'Filter zu Tiere' })).toContainElement(feld());
    expect(filter()).toHaveAccessibleName('Filter');
    expect(filter()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Sortieren' })).toBeNull();

    await userEvent.click(filter());
    expect(filter()).toHaveAttribute('aria-expanded', 'true');
    const flaeche = document.getElementById(filter().getAttribute('aria-controls')!)!;
    expect(within(flaeche).getByRole('button', { name: 'Sortieren' })).toBeVisible();

    await userEvent.click(filter());
    expect(screen.queryByRole('button', { name: 'Sortieren' })).toBeNull();
  });

  it('ohne Wahl steht nur die eine Zeile da', () => {
    const { container } = render(true);
    expect(container.querySelector('.lfh-filterbereich')!.children).toHaveLength(2);
  });

  it('nennt jede gesetzte Wahl als Text und hebt genau sie auf, auch zugeklappt', async () => {
    const hund = vi.fn();
    const gross = vi.fn();
    render(true, {
      stand: '3 von 12 Tieren',
      gesetzt: [
        { text: 'Spezies: Hund', onAufheben: hund },
        { text: 'Größe: Groß', onAufheben: gross },
      ],
    });
    expect(filter()).toHaveAccessibleName('Filter (2)');
    expect(screen.getByRole('status')).toHaveTextContent('3 von 12 Tieren');
    expect(screen.getByText('Größe: Groß')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Spezies: Hund aufheben' }));
    expect(hund).toHaveBeenCalledOnce();
    expect(gross).not.toHaveBeenCalled();
    expect(filter()).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Alle aufheben' }));
    expect(hund).toHaveBeenCalledTimes(2);
    expect(gross).toHaveBeenCalledOnce();
  });

  it('zählt und hebt mit „Alle aufheben“ nur auf, was die Liste einschränkt', async () => {
    const [hund, groesse, sort, onSucheLeeren] = [vi.fn(), vi.fn(), vi.fn(), vi.fn()];
    const nurOrdnung = {
      text: 'Sortiert: Status, absteigend',
      onAufheben: sort,
      isEinschraenkung: false,
    };
    const spezies = { text: 'Spezies: Hund', onAufheben: hund };
    const alleAufheben = () => screen.queryByRole('button', { name: 'Alle aufheben' });
    const { rerender } = render(true, { gesetzt: [nurOrdnung] });
    expect(filter()).toHaveAccessibleName('Filter');
    expect(screen.getByText('Sortiert: Status, absteigend')).toBeVisible();

    // Eine Einschränkung neben der Sortierung hebt ihre eigene Taste auf.
    rerender(true, { gesetzt: [spezies, nurOrdnung] });
    expect(filter()).toHaveAccessibleName('Filter (1)');
    expect(alleAufheben()).toBeNull();

    rerender(true, { gesetzt: [nurOrdnung], onSucheLeeren });
    expect(alleAufheben()).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Suche leeren' }));
    expect(onSucheLeeren).toHaveBeenCalledOnce();

    rerender(true, {
      gesetzt: [spezies, nurOrdnung, { text: 'Größe: Groß', onAufheben: groesse }],
      onSucheLeeren,
    });
    expect(filter()).toHaveAccessibleName('Filter (2)');
    await userEvent.click(alleAufheben()!);
    expect(hund).toHaveBeenCalledOnce();
    expect(groesse).toHaveBeenCalledOnce();
    expect(onSucheLeeren).toHaveBeenCalledTimes(2);
    expect(sort).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('button', { name: 'Sortiert: Status, absteigend aufheben' }),
    );
    expect(sort).toHaveBeenCalledOnce();
  });

  it('eine Suche lässt sich mit einem Druck leeren, allein und mit den Wahlen', async () => {
    const onSucheLeeren = vi.fn();
    const hund = vi.fn();
    const { rerender } = render(true, { onSucheLeeren, stand: '1 von 12 Tieren' });
    // Die Suche steht schon da: Sie zählt nicht in „Filter (n)“.
    expect(filter()).toHaveAccessibleName('Filter');
    await userEvent.click(screen.getByRole('button', { name: 'Suche leeren' }));
    expect(onSucheLeeren).toHaveBeenCalledOnce();
    expect(filter()).toHaveFocus();

    rerender(true, { gesetzt: [{ text: 'Spezies: Hund', onAufheben: hund }] });
    await userEvent.click(screen.getByRole('button', { name: 'Alle aufheben' }));
    expect(onSucheLeeren).toHaveBeenCalledTimes(2);
    expect(hund).toHaveBeenCalledOnce();
  });

  it('trägt die Seite die Taste, geht der Fokus nach dem Aufheben zu ihr', async () => {
    function Probe() {
      const knopfRef = useRef<HTMLButtonElement>(null);
      const [isGesetzt, setIsGesetzt] = useState(true);
      return (
        <Rahmen isHandy>
          <button type="button" ref={knopfRef}>
            Filter
          </button>
          <FilterBereich
            name="Filter zu Tiere"
            gesetzt={
              isGesetzt ? [{ text: 'Spezies: Hund', onAufheben: () => setIsGesetzt(false) }] : []
            }
            isOffen={false}
            knopfRef={knopfRef}
          />
        </Rahmen>
      );
    }
    renderMitProviders(<Probe />);
    await userEvent.click(screen.getByRole('button', { name: 'Spezies: Hund aufheben' }));
    expect(filter()).toHaveFocus();
  });

  it('beim Wechsel des Rahmens behält die Suche Text und Fokus, offen bleibt offen', async () => {
    const { rerender } = render(true, { davor: <i>davor</i> });
    await userEvent.click(filter());
    await userEvent.type(feld(), 'Rex');
    const vorher = feld();
    rerender(false);
    expect(feld()).toBe(vorher);
    expect(feld()).toHaveFocus();
    rerender(true);
    expect(feld()).toBe(vorher);
    expect(feld()).toHaveValue('Rex');
    expect(feld()).toHaveFocus();
    expect(filter()).toHaveAttribute('aria-expanded', 'true');
  });

  it('trägt die Seite die Taste, steht hier keine zweite', () => {
    const { rerender } = render(true, { isOffen: false });
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sortieren' })).toBeNull();
    rerender(true, { isOffen: true });
    expect(screen.getByRole('button', { name: 'Sortieren' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
  });

  it('verbirgt nichts hinter einem Druck, wo er keine Zeile spart', () => {
    render(true, { suche: undefined, children: <button type="button">Sortieren</button> });
    expect(screen.getByRole('button', { name: 'Sortieren' })).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
  });

  it('stellt eine einzelne Wahl nur auf Wunsch hinter „Filter“', () => {
    render(true, {
      suche: undefined,
      children: <button type="button">Stufe</button>,
      isEinzelnVerborgen: true,
    });
    expect(screen.queryByRole('button', { name: 'Stufe' })).toBeNull();
    expect(filter()).toHaveAttribute('aria-expanded', 'false');
  });

  it('nennt nur die Zahl, wo die Seite das Gesetzte an anderer Stelle zeigt', () => {
    render(true, { zahl: 3 });
    expect(filter()).toHaveAccessibleName('Filter (3)');
    expect(screen.queryByRole('group', { name: 'Gesetzte Filter' })).toBeNull();
  });

  it('zählt mehrere Wahlen auch in einem Fragment', () => {
    render(true, { suche: undefined });
    expect(filter()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Sortieren' })).toBeNull();
  });

  it('ohne Wahlen fehlt die Taste, was danach steht, bleibt', () => {
    render(true, { children: null, danach: <i>2 Gruppen</i> });
    expect(screen.queryByRole('button', { name: /^Filter/ })).toBeNull();
    expect(screen.getByText('2 Gruppen')).toBeVisible();
  });

  it('zugeklappt, ohne Suche und ohne Gesetztes nimmt er unter der Taste der Seite keinen Platz', () => {
    const { container, rerender } = render(true, { isOffen: false, suche: undefined });
    expect(container.querySelector('.lfh-filterbereich')).toBeNull();
    rerender(true, { isOffen: true, wahlenId: 'wahlen-der-seite' });
    expect(document.getElementById('wahlen-der-seite')).toContainElement(
      screen.getByRole('button', { name: 'Sortieren' }),
    );
    rerender(true, { gesetzt: [{ text: 'Spezies: Hund', onAufheben: vi.fn() }] });
    expect(screen.getByText('Spezies: Hund')).toBeVisible();
  });
});
