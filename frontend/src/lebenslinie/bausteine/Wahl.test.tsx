import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Fragenleiste } from './Fragenleiste';
import { Wahl } from './Wahl';

type Raum = 'nord' | 'mitte' | 'sued';
const RAEUME: { wert: Raum; text: string; gesperrt?: string }[] = [
  { wert: 'nord', text: 'Nord' },
  { wert: 'mitte', text: 'Mitte', gesperrt: 'voll' },
  { wert: 'sued', text: 'Süd' },
];

function Probe({ start = null, onWahl }: { start?: Raum | null; onWahl: (r: Raum) => void }) {
  const [wert, setWert] = useState<Raum | null>(start);
  return (
    <>
      <Wahl
        name="Abschnitt"
        wert={wert}
        optionen={RAEUME}
        onWahl={(r) => {
          setWert(r);
          onWahl(r);
        }}
      />
      <button type="button">danach</button>
    </>
  );
}

const option = (name: string) => screen.getByRole('radio', { name });

beforeAll(() => applyLebenslinieCss('Wahl', 'Waehlbar', 'Fragenleiste'));
afterEach(() => vi.restoreAllMocks());

describe('Wahl', () => {
  test('Pfeiltasten bewegen nur den Fokus, Enter wählt', async () => {
    const wahl = vi.fn();
    render(<Probe start="nord" onWahl={wahl} />);
    await userEvent.tab();
    expect(option('Nord')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}{ArrowDown}');
    expect(option('Süd')).toHaveFocus();
    expect(option('Nord')).toBeChecked();
    expect(wahl).not.toHaveBeenCalled();

    await userEvent.keyboard('{Enter}');
    expect(wahl).toHaveBeenCalledExactlyOnceWith('sued');
    expect(option('Süd')).toBeChecked();
    expect(option('Nord')).not.toBeChecked();
  });

  test('ein Druck auf das Gewählte wählt nur mit `erneutWaehlbar`', async () => {
    const wahl = vi.fn();
    const seite = (erneutWaehlbar: boolean) => (
      <Wahl
        name="Abschnitt"
        wert="nord"
        erneutWaehlbar={erneutWaehlbar}
        optionen={RAEUME}
        onWahl={wahl}
      />
    );
    const { rerender } = render(seite(false));
    await userEvent.click(option('Nord'));
    expect(wahl).not.toHaveBeenCalled();
    rerender(seite(true));
    expect(option('Nord')).toBeChecked();
    await userEvent.click(option('Nord'));
    expect(wahl).toHaveBeenCalledExactlyOnceWith('nord');
  });

  test('solange gespeichert wird, wählt nichts; der Grund steht nur beim Vorlesen, nichts rückt', async () => {
    const wahl = vi.fn();
    const seite = (laeuft: boolean) => (
      <LebenslinieWurzel>
        <Wahl
          name="Abschnitt"
          wert="nord"
          erneutWaehlbar
          laeuft={laeuft}
          optionen={RAEUME}
          onWahl={wahl}
        />
      </LebenslinieWurzel>
    );
    const { rerender } = render(seite(false));
    const mass = () => {
      const { padding, borderWidth } = getComputedStyle(option('Süd'));
      return [padding, borderWidth];
    };
    const vorher = mass();
    await userEvent.tab();
    rerender(seite(true));
    expect(option('Nord')).toHaveFocus();
    expect(option('Süd')).toHaveAttribute('aria-disabled', 'true');
    expect(option('Süd')).toHaveAccessibleDescription('Wird gespeichert');
    expect(option('Mitte')).toHaveAccessibleDescription('voll');
    expect(screen.getByText('Wird gespeichert')).not.toBeVisible();
    expect(mass()).toEqual(vorher);
    await userEvent.click(option('Süd'));
    await userEvent.keyboard('{Enter} ');
    expect(wahl).not.toHaveBeenCalled();
  });

  test('am Ende geht es vorn weiter, Pos1 und Ende springen', async () => {
    render(<Probe onWahl={vi.fn()} />);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowLeft}');
    expect(option('Süd')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(option('Nord')).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(option('Süd')).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(option('Nord')).toHaveFocus();
  });

  test('ist ein Halt mit Tab, und Verlassen wählt nicht', async () => {
    const wahl = vi.fn();
    render(<Probe start="nord" onWahl={wahl} />);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}');
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'danach' })).toHaveFocus();
    expect(wahl).not.toHaveBeenCalled();
    // Zurück geht es auf das Gewählte, nicht auf den letzten Halt der Pfeile.
    await userEvent.tab({ shift: true });
    expect(option('Nord')).toHaveFocus();
  });

  test('ohne Vorbelegung ist nichts gewählt, der Name steht sichtbar darüber', () => {
    render(<Probe onWahl={vi.fn()} />);
    expect(screen.getByRole('radiogroup', { name: 'Abschnitt' })).toBeVisible();
    expect(screen.getByText('Abschnitt')).toBeVisible();
    for (const o of screen.getAllByRole('radio')) expect(o).not.toBeChecked();
  });

  test('eine gesperrte Möglichkeit nennt den Grund, ist erreichbar und wählt nicht', async () => {
    const wahl = vi.fn();
    render(<Probe start="nord" onWahl={wahl} />);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowRight}');
    const mitte = option('Mitte');
    expect(mitte).toHaveFocus();
    expect(mitte).toHaveAttribute('aria-disabled', 'true');
    expect(mitte).toHaveAccessibleDescription('voll');
    expect(screen.getByText('voll')).toBeVisible();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(mitte);
    expect(wahl).not.toHaveBeenCalled();
    expect(option('Nord')).toBeChecked();
  });

  test('das Gewählte noch einmal antippen meldet nichts', async () => {
    const wahl = vi.fn();
    render(<Probe start="nord" onWahl={wahl} />);
    await userEvent.click(option('Nord'));
    expect(wahl).not.toHaveBeenCalled();
  });

  test('ein Doppeltipp meldet einmal, auch wenn der neue Wert noch unterwegs ist', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const wahl = vi.fn();
    render(<Wahl name="Abschnitt" wert="nord" optionen={RAEUME} onWahl={wahl} />);
    await userEvent.dblClick(option('Süd'));
    expect(wahl).toHaveBeenCalledExactlyOnceWith('sued');
  });

  test('ein Fehlgriff lässt sich sofort berichtigen', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const wahl = vi.fn();
    render(<Probe onWahl={wahl} />);
    await userEvent.click(option('Süd'));
    await userEvent.click(option('Nord'));
    expect(wahl.mock.calls).toEqual([['sued'], ['nord']]);
  });

  test('gehaltenes Enter, das den Fokus erst hierher bringt, wählt nicht', () => {
    render(<Probe start="nord" onWahl={vi.fn()} />);
    // Verhindert ist der Druck, den der Browser sonst aus der Taste macht.
    const enter = (repeat: boolean) => {
      const e = createEvent.keyDown(option('Süd'), { key: 'Enter', repeat });
      fireEvent(option('Süd'), e);
      return e.defaultPrevented;
    };
    expect(enter(true)).toBe(true);
    expect(enter(false)).toBe(false);
  });

  test('das Gewählte sieht aus wie eine gestellte Frage', () => {
    render(
      <LebenslinieWurzel>
        <Wahl name="Abschnitt" wert="nord" optionen={RAEUME} onWahl={vi.fn()} />
        <Fragenleiste
          fragen={[{ key: 'frei', text: 'frei', zahl: 3 }]}
          aktiv="frei"
          onFrage={vi.fn()}
          suche={{ name: 'Suche', wert: '', onWert: vi.fn() }}
        />
      </LebenslinieWurzel>,
    );
    const aussehen = (element: Element) => {
      const s = getComputedStyle(element);
      return [s.backgroundColor, s.borderTopColor, s.boxShadow];
    };
    expect(aussehen(option('Nord'))).toEqual(
      aussehen(screen.getByRole('button', { name: 'frei 3' })),
    );
    expect(aussehen(option('Nord'))).not.toEqual(aussehen(option('Süd')));
  });

  test('ein Ziel ist so hoch, wie die Hand es braucht', () => {
    render(
      <LebenslinieWurzel hand="handschuh">
        <Probe onWahl={vi.fn()} />
      </LebenslinieWurzel>,
    );
    expect(getComputedStyle(option('Nord')).minHeight).toBe('72px');
  });
});
