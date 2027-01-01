import { useState } from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { PlatzProvider, useSuchPlatz } from '../rahmen/PlatzContext';
import { Fragenleiste } from './Fragenleiste';

const FRAGEN = [
  { key: 'frei', text: 'frei', zahl: 1200 },
  { key: 'ohne', text: 'ohne Auftrag', zahl: null },
  { key: 'aus', text: 'Ausfall', zahl: 0 },
  { key: 'mat', text: 'Material offen', zahl: 1, gesperrt: 'keine Freigabe' },
];

function Probe({ start = null, onFrage }: { start?: string | null; onFrage?: () => void }) {
  const [aktiv, setAktiv] = useState<string | null>(start);
  const [suche, setSuche] = useState('');
  return (
    <Fragenleiste
      fragen={FRAGEN}
      aktiv={aktiv}
      onFrage={(key) => {
        onFrage?.();
        setAktiv(key);
      }}
      suche={{ beispiel: 'Einheit, Fahrzeug, Name', wert: suche, onWert: setSuche }}
    />
  );
}

const frage = (name: string | RegExp) => screen.getByRole('button', { name });

afterEach(() => vi.restoreAllMocks());

describe('Fragenleiste', () => {
  test('Frage ohne Daten ist gesperrt, nicht 0', async () => {
    const onFrage = vi.fn();
    render(<Probe onFrage={onFrage} />);
    const ohne = frage(/ohne Auftrag/);
    expect(ohne).not.toHaveTextContent('0');
    expect(ohne).toHaveAttribute('aria-disabled', 'true');
    expect(ohne).toHaveAccessibleDescription('nicht geladen');
    expect(screen.getByText('nicht geladen')).toBeVisible();
    await userEvent.click(ohne);
    expect(onFrage).not.toHaveBeenCalled();
    expect(frage(/Material offen/)).toHaveAccessibleDescription('keine Freigabe');
    expect(frage('Ausfall 0')).not.toHaveAttribute('aria-disabled');
  });

  test.each([
    [null, 'ohne'],
    ['neu', 'neu'],
  ])('sperrt ein Grund mehrere, steht er einmal da und gilt für jede: gestellt %s', (aktiv, wo) => {
    const G = 'Keine Berechtigung';
    render(
      <Fragenleiste
        fragen={[
          { key: 'neu', text: 'neu', zahl: null, gesperrt: G },
          { key: 'ohne', text: 'ohne Bearbeiter', zahl: null, gesperrt: G },
          { key: 'lage', text: 'Lage', zahl: 2 },
        ]}
        aktiv={aktiv}
        onFrage={() => undefined}
        suche={{ beispiel: 'Absender', wert: '', onWert: () => undefined }}
      />,
    );
    for (const name of [/^neu/, /ohne Bearbeiter/])
      expect(frage(name)).toHaveAccessibleDescription(G);
    const sichtbar = screen.getAllByText(G).filter((e) => !e.hidden);
    expect(sichtbar).toHaveLength(1);
    expect(sichtbar[0].closest('.ll-fragen-platz')).toContainElement(
      frage(wo === 'neu' ? /^neu/ : /ohne Bearbeiter/),
    );
  });

  test('`isImmer` steht auch schmal da, die übrigen hinter „Filter“', async () => {
    const weg = () =>
      [...document.querySelectorAll('[data-weitere]')].map((e) => e.textContent?.trim());
    render(
      <Fragenleiste
        fragen={[
          { key: 'a', text: 'Alpha', marke: <b>A lang</b>, zahl: 1, isImmer: true },
          ...['b', 'c', 'd'].map((key) => ({ key, text: key, zahl: 0 })),
        ]}
        aktiv="c"
        onFrage={() => undefined}
        suche={{ wert: '', onWert: () => undefined }}
      />,
    );
    expect(frage('A lang 1')).toBeInTheDocument();
    // Die gestellte steht wie immer da.
    expect(weg()).toEqual(['b 0', 'd 0']);
    await userEvent.click(frage('Filter'));
    expect(weg()).toEqual([]);
  });

  test('lädt nur eine Frage noch, steht es an ihr; lädt alles, nur „—“', () => {
    const leiste = (isAllesLadend: boolean) => (
      <Fragenleiste
        fragen={[
          { key: 'frei', text: 'frei', zahl: 1, laedt: isAllesLadend },
          { key: 'erwartet', text: 'erwartet', zahl: null, laedt: true },
        ]}
        aktiv={null}
        onFrage={vi.fn()}
        suche={{ wert: '', onWert: vi.fn() }}
      />
    );
    const { rerender } = render(leiste(true));
    expect(frage('erwartet —')).toBeVisible();
    rerender(leiste(false));
    expect(frage('erwartet lädt')).toBeVisible();
  });

  test('eine unvollständige Zahl sagt es und nennt den Grund; stellen lässt sich die Frage', async () => {
    const onFrage = vi.fn();
    render(
      <Fragenleiste
        fragen={[
          { key: 'aus', text: 'Ausfall', zahl: 2, unvollstaendig: 'Material: keine Freigabe' },
        ]}
        aktiv={null}
        onFrage={onFrage}
        suche={{ wert: '', onWert: vi.fn() }}
      />,
    );
    const ausfall = frage('Ausfall mind. 2');
    expect(ausfall).toHaveAccessibleDescription('Material: keine Freigabe');
    expect(ausfall).toHaveAttribute('title', 'Material: keine Freigabe');
    await userEvent.click(ausfall);
    expect(onFrage).toHaveBeenCalledWith('aus');
  });

  test('ein Druck fragt, ein zweiter nimmt die Frage weg', async () => {
    render(<Probe />);
    await userEvent.click(frage('frei 1.200'));
    expect(frage('frei 1.200')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(frage('frei 1.200'));
    expect(frage('frei 1.200')).toHaveAttribute('aria-pressed', 'false');
  });

  test('ein Doppelklick fragt einmal, eine andere Frage gilt sofort', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    render(<Probe />);
    await userEvent.dblClick(frage('frei 1.200'));
    expect(frage('frei 1.200')).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(frage('Ausfall 0'));
    expect(frage('Ausfall 0')).toHaveAttribute('aria-pressed', 'true');
  });

  test('eine gestellte Frage lässt sich auch ohne Daten wegnehmen', async () => {
    render(<Probe start="ohne" />);
    await userEvent.click(frage(/ohne Auftrag/));
    expect(frage(/ohne Auftrag/)).toHaveAttribute('aria-pressed', 'false');
  });

  test('die Suche hat ein Etikett, und das leere Feld sagt, wonach sie sucht', async () => {
    render(<Probe />);
    const suche = screen.getByRole('textbox', { name: 'Suche' });
    expect(suche).toHaveAttribute('placeholder', 'Einheit, Fahrzeug, Name');
    await userEvent.type(suche, 'San');
    expect(suche).toHaveValue('San');
  });

  test('Enter in der Suche übernimmt, wenn der Aufrufer es will', async () => {
    const uebernehmen = vi.fn();
    render(
      <Fragenleiste
        fragen={FRAGEN}
        aktiv={null}
        onFrage={vi.fn()}
        suche={{ wert: 'San', onWert: vi.fn(), onUebernehmen: uebernehmen }}
      />,
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Suche' }), '{Enter}');
    expect(uebernehmen).toHaveBeenCalledTimes(1);
  });

  test('Pfeil runter und hoch in der Suche gehen zum nächsten und vorigen Treffer', async () => {
    const pfeil = vi.fn();
    render(
      <Fragenleiste
        fragen={FRAGEN}
        aktiv={null}
        onFrage={vi.fn()}
        suche={{ wert: 'San', onWert: vi.fn(), onPfeil: pfeil }}
      />,
    );
    await userEvent.type(screen.getByRole('textbox', { name: 'Suche' }), '{ArrowDown}{ArrowUp}');
    expect(pfeil.mock.calls).toEqual([[1], [-1]]);
  });

  test('was noch lädt, ist „—“ und lässt sich nicht stellen', async () => {
    const onFrage = vi.fn();
    render(
      <Fragenleiste
        fragen={[{ key: 'frei', text: 'frei', zahl: null, laedt: true }]}
        aktiv={null}
        onFrage={onFrage}
        suche={{ wert: '', onWert: vi.fn(), laedt: true }}
      />,
    );
    expect(frage('frei —')).toHaveAttribute('aria-disabled', 'true');
    expect(frage('frei —')).toHaveAccessibleDescription('lädt');
    await userEvent.click(frage('frei —'));
    expect(onFrage).not.toHaveBeenCalled();
    const suche = screen.getByRole('textbox', { name: 'Suche' });
    expect(suche).toHaveAttribute('readonly');
    expect(suche).toHaveAccessibleDescription('lädt');
  });

  test('das Ergebnis der Suche steht daneben, sein Platz auch ohne', () => {
    const leiste = (ergebnis: string) => (
      <Fragenleiste
        fragen={FRAGEN}
        aktiv={null}
        onFrage={vi.fn()}
        suche={{ wert: 'San', onWert: vi.fn(), ergebnis }}
      />
    );
    const { rerender } = render(leiste(''));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    rerender(leiste('3 von 5'));
    expect(screen.getByRole('status')).toHaveTextContent('3 von 5');
  });

  test('solange etwas in der Suche steht, weiß es die Reihe: Eng tritt „Filter“ dem Ergebnis den Platz ab', async () => {
    render(<Probe />);
    const reihe = document.querySelector('.ll-fragen-suche')!;
    expect(reihe).not.toHaveAttribute('data-sucht');
    await userEvent.type(screen.getByRole('textbox', { name: 'Suche' }), 'San');
    expect(reihe).toHaveAttribute('data-sucht');
  });

  describe('quer am Handy, im Kopf der Seite', () => {
    function Kopf() {
      const setSuchOrt = useSuchPlatz();
      const [isQuer, setIsQuer] = useState(false);
      return (
        <>
          {isQuer && <header ref={setSuchOrt} />}
          <button onClick={() => setIsQuer(!isQuer)}>drehen</button>
        </>
      );
    }
    const renderMitKopf = (start?: string) =>
      render(
        <PlatzProvider>
          <Kopf />
          <Probe start={start} />
        </PlatzProvider>,
      );
    const feld = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Suche' });
    const kopf = () => screen.queryByRole('banner');
    // `fireEvent` lässt den Fokus, wo er ist, wie ein gedrehtes Gerät.
    const drehe = () => fireEvent.click(frage('drehen'));

    test('Suche, „Filter“ und die gestellte Frage stehen im Kopf, aufgeklappt alle Fragen darunter', async () => {
      renderMitKopf('aus');
      drehe();
      expect(kopf()).toContainElement(feld());
      expect(kopf()).toContainElement(frage('Filter'));
      expect(kopf()).toContainElement(frage('Ausfall 0'));
      expect(screen.getAllByRole('button', { name: 'Ausfall 0' })).toHaveLength(1);
      await userEvent.click(frage('Filter'));
      expect(kopf()).not.toContainElement(frage('Ausfall 0'));
      // Ein Griff nimmt sie weg, auch im Kopf.
      await userEvent.click(frage('Filter'));
      await userEvent.click(frage('Ausfall 0'));
      expect(kopf()).not.toContainElement(frage('Ausfall 0'));
    });

    test('gedreht bleiben Text, Schreibmarke und Fokus im selben Feld', async () => {
      renderMitKopf();
      drehe();
      const vorher = feld();
      await userEvent.type(vorher, 'San-Zug');
      vorher.setSelectionRange(3, 3);
      drehe();
      expect(kopf()).toBeNull();
      expect(feld()).toBe(vorher);
      expect(vorher).toHaveValue('San-Zug');
      expect(vorher).toHaveFocus();
      expect(vorher.selectionStart).toBe(3);
    });

    test('getippt wird, wo das Feld steht: Es zieht erst um, wenn niemand mehr darin ist', async () => {
      renderMitKopf();
      await userEvent.type(feld(), 'San');
      drehe();
      expect(kopf()).not.toContainElement(feld());
      expect(feld()).toHaveFocus();
      act(() => feld().blur());
      expect(kopf()).toContainElement(feld());
      expect(feld()).toHaveValue('San');
    });
  });

  test('„Filter“ klappt auf und wieder zu und heißt dabei gleich', async () => {
    render(<Probe />);
    await userEvent.click(frage('Filter'));
    expect(frage('Filter')).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(frage('Filter'));
    expect(frage('Filter')).toHaveAttribute('aria-expanded', 'false');
  });

  test('was daneben steht, gehört zur Reihe der Fragen und schaltet keine', async () => {
    const onFrage = vi.fn();
    const onDaneben = vi.fn();
    render(
      <Fragenleiste
        fragen={FRAGEN}
        aktiv="frei"
        onFrage={onFrage}
        daneben={<button onClick={onDaneben}>Zeit, Ort</button>}
        suche={{ beispiel: 'Name', wert: '', onWert: () => undefined }}
      />,
    );
    expect(screen.getByRole('group', { name: 'Filter' })).toContainElement(frage('Zeit, Ort'));
    await userEvent.click(frage('Zeit, Ort'));
    expect(onDaneben).toHaveBeenCalledOnce();
    expect(onFrage).not.toHaveBeenCalled();
  });

  test('das Wort „Fragen“ steht nirgends, auch nicht im Vorgelesenen', async () => {
    const { container } = render(<Probe />);
    await userEvent.click(frage(/^frei/));
    await userEvent.click(frage('Filter'));
    expect(screen.getByRole('group', { name: 'Filter' })).toBeInTheDocument();
    const gelesen = [...container.querySelectorAll('[aria-label], [title]')].flatMap((e) => [
      e.getAttribute('aria-label'),
      e.getAttribute('title'),
    ]);
    expect([container.textContent, ...gelesen].join(' ')).not.toMatch(/Frage/);
  });
});
