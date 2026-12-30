import { useState } from 'react';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Feld } from './Feld';

beforeAll(() => applyLebenslinieCss('Feld'));

function Probe({
  mehrzeilig,
  onUebernehmen,
}: {
  mehrzeilig?: boolean;
  onUebernehmen: (wert: string) => void;
}) {
  const [wert, setWert] = useState('');
  return (
    <>
      <Feld
        name="Auftrag"
        wert={wert}
        onWert={setWert}
        onUebernehmen={() => onUebernehmen(wert)}
        mehrzeilig={mehrzeilig}
      />
      <p>daneben</p>
    </>
  );
}

const feld = () => screen.getByRole('textbox', { name: 'Auftrag' });

describe('Feld', () => {
  test('Enter übernimmt, Tab und Klick daneben nicht', async () => {
    const uebernehmen = vi.fn();
    render(<Probe onUebernehmen={uebernehmen} />);
    await userEvent.type(feld(), 'Absperren');
    await userEvent.tab();
    expect(feld()).not.toHaveFocus();
    await userEvent.click(feld());
    await userEvent.click(screen.getByText('daneben'));
    expect(feld()).not.toHaveFocus();
    expect(uebernehmen).not.toHaveBeenCalled();
    expect(feld()).toHaveValue('Absperren');

    await userEvent.type(feld(), '{Enter}');
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith('Absperren');
  });

  test('Enter übernimmt nicht, solange es gehalten wird oder eine Eingabemethode offen ist', () => {
    const uebernehmen = vi.fn();
    render(<Probe onUebernehmen={uebernehmen} />);
    fireEvent.keyDown(feld(), { key: 'Enter', repeat: true });
    fireEvent.keyDown(feld(), { key: 'Enter', isComposing: true });
    expect(uebernehmen).not.toHaveBeenCalled();
  });

  test('Enter schickt ein Formular darum nicht noch einmal ab', async () => {
    const abschicken = vi.fn((e: React.FormEvent) => e.preventDefault());
    const uebernehmen = vi.fn();
    render(
      <form onSubmit={abschicken}>
        <Probe onUebernehmen={uebernehmen} />
      </form>,
    );
    await userEvent.type(feld(), 'x{Enter}');
    expect(uebernehmen).toHaveBeenCalledTimes(1);
    expect(abschicken).not.toHaveBeenCalled();
  });

  test('mehrzeilig bricht Enter um, Strg+Enter übernimmt', async () => {
    const uebernehmen = vi.fn();
    render(<Probe mehrzeilig onUebernehmen={uebernehmen} />);
    await userEvent.type(feld(), 'eins{Enter}zwei');
    expect(uebernehmen).not.toHaveBeenCalled();
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith('eins\nzwei');
  });

  test('der Fehler steht am Feld, das Getippte bleibt', () => {
    const { rerender } = render(<Feld name="Zeit" wert="2561" onWert={vi.fn()} art="zeit" />);
    const zeit = screen.getByRole('textbox', { name: 'Zeit' });
    expect(zeit).not.toBeInvalid();
    rerender(
      <Feld name="Zeit" wert="2561" onWert={vi.fn()} art="zeit" fehler="Keine Uhrzeit, HHMM" />,
    );
    expect(zeit).toBeInvalid();
    expect(zeit).toHaveAccessibleDescription('Keine Uhrzeit, HHMM');
    expect(screen.getByRole('alert')).toHaveTextContent('Keine Uhrzeit, HHMM');
    expect(zeit).toHaveValue('2561');
  });

  test.each([false, true])(
    'gesperrt steht der Grund am Feld, es bleibt mit Tab erreichbar und nimmt nichts an (mehrzeilig %s)',
    async (mehrzeilig) => {
      const [onWert, uebernehmen] = [vi.fn(), vi.fn()];
      const probe = (gesperrt?: string, fehler?: string) => (
        <LebenslinieWurzel>
          <Feld
            name="Auftrag"
            wert="Absperren"
            onWert={onWert}
            onUebernehmen={uebernehmen}
            mehrzeilig={mehrzeilig}
            gesperrt={gesperrt}
            fehler={fehler}
          />
        </LebenslinieWurzel>
      );
      const { rerender } = render(probe('Wird gespeichert'));
      expect(screen.getByText('Wird gespeichert')).toBeVisible();
      expect(feld()).toHaveAccessibleDescription('Wird gespeichert');
      expect(getComputedStyle(feld()).borderColor).toBe('rgba(0, 0, 0, 0)');
      await userEvent.tab();
      expect(feld()).toHaveFocus();
      await userEvent.keyboard('x{Enter}{Control>}{Enter}{/Control}');
      expect(onWert).not.toHaveBeenCalled();
      expect(uebernehmen).not.toHaveBeenCalled();

      rerender(probe('Ohne Verbindung', 'Zu lang'));
      expect(feld()).toHaveAccessibleDescription('Ohne Verbindung Zu lang');
      rerender(probe());
      expect(feld()).toHaveFocus();
      expect(feld()).not.toHaveAccessibleDescription();
      await userEvent.keyboard('x');
      expect(onWert).toHaveBeenCalledOnce();
    },
  );

  test('solange gespeichert wird, nimmt es nichts an und sagt es nur beim Vorlesen', async () => {
    const [onWert, uebernehmen] = [vi.fn(), vi.fn()];
    render(<Feld name="Auftrag" wert="x" onWert={onWert} onUebernehmen={uebernehmen} laeuft />);
    expect(feld()).toHaveAccessibleDescription('Wird gespeichert');
    expect(screen.getByText('Wird gespeichert')).not.toBeVisible();
    await userEvent.type(feld(), 'y{Enter}');
    expect(onWert).not.toHaveBeenCalled();
    expect(uebernehmen).not.toHaveBeenCalled();
  });

  test.each(['zahl', 'zeit'] as const)('%s ruft die Zifferntastatur, Text nicht', (art) => {
    render(
      <>
        <Feld name="Ziffern" wert="" onWert={vi.fn()} art={art} />
        <Feld name="Text" wert="" onWert={vi.fn()} />
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Ziffern' })).toHaveAttribute(
      'inputmode',
      'numeric',
    );
    expect(screen.getByRole('textbox', { name: 'Text' })).not.toHaveAttribute('inputmode');
  });

  test.each([
    [false, true],
    [true, false],
  ])(
    'gehaltenes Enter in einem Formular, mehrzeilig %s: verhindert %s',
    (mehrzeilig, verhindert) => {
      const uebernehmen = vi.fn();
      render(
        <form>
          <Probe mehrzeilig={mehrzeilig} onUebernehmen={uebernehmen} />
        </form>,
      );
      // Verhindert ist das Abschicken, das der Browser sonst aus Enter macht. Mehrzeilig bricht das
      // gehaltene Enter weiter um.
      const e = createEvent.keyDown(feld(), { key: 'Enter', repeat: true });
      fireEvent(feld(), e);
      expect(e.defaultPrevented).toBe(verhindert);
      expect(uebernehmen).not.toHaveBeenCalled();
    },
  );

  test('ein Ziel ist so hoch, wie die Hand es braucht', () => {
    render(
      <LebenslinieWurzel hand="handschuh">
        <Probe onUebernehmen={vi.fn()} />
      </LebenslinieWurzel>,
    );
    expect(getComputedStyle(feld()).minHeight).toBe('72px');
  });

  describe('mit einem Vorschlag', () => {
    const Vorbelegt = () => {
      const [wert, setWert] = useState('Lage unverändert');
      return (
        <Feld name="Auftrag" mehrzeilig wert={wert} onWert={setWert} vorschlag="Lage unverändert" />
      );
    };

    test('ersetzt Tippen ihn, gleich wie der Fokus hineinkam', async () => {
      const { unmount } = render(<Vorbelegt />);
      await userEvent.tab();
      await userEvent.keyboard('Neu');
      expect(feld()).toHaveValue('Neu');
      unmount();
      render(<Vorbelegt />);
      await userEvent.click(feld());
      await userEvent.keyboard('Neu');
      expect(feld()).toHaveValue('Neu');
    });

    test('ergänzt ihn, wer im Feld noch einmal hineinklickt, und Eigenes bleibt beim Tippen stehen', async () => {
      render(<Vorbelegt />);
      await userEvent.click(feld());
      await userEvent.click(feld());
      await userEvent.keyboard(', Wasser');
      expect(feld()).toHaveValue('Lage unverändert, Wasser');
      await userEvent.tab();
      await userEvent.click(feld());
      await userEvent.keyboard(' da');
      expect(feld()).toHaveValue('Lage unverändert, Wasser da');
    });
  });
});
