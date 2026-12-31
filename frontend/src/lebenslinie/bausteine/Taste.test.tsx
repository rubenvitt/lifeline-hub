import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Taste } from './Taste';
import { TastenRuheContext } from './tastenRuhe';

beforeAll(() => applyLebenslinieCss('Taste'));
afterEach(() => vi.restoreAllMocks());

describe('Taste', () => {
  test('gesperrte Taste nennt den Grund und bleibt mit Tab erreichbar', async () => {
    const klick = vi.fn();
    render(
      <Taste gesperrt="Kein Schreibrecht für Einheiten" onClick={klick}>
        Verschieben
      </Taste>,
    );
    await userEvent.tab();
    const t = screen.getByRole('button', { name: /Verschieben/ });
    expect(t).toHaveFocus();
    expect(t).toHaveAttribute('aria-disabled', 'true');
    expect(t).toHaveAccessibleDescription('Kein Schreibrecht für Einheiten');
    expect(screen.getByText('Kein Schreibrecht für Einheiten')).toBeVisible();
    await userEvent.click(t);
    await userEvent.keyboard('{Enter} ');
    expect(klick).not.toHaveBeenCalled();
  });

  test('löst mit Klick, Enter und Leertaste aus', async () => {
    const klick = vi.fn();
    render(<Taste onClick={klick}>Verschieben</Taste>);
    await userEvent.click(screen.getByRole('button', { name: 'Verschieben' }));
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(klick).toHaveBeenCalledTimes(3);
  });

  test('Doppelklick löst einmal aus, danach nimmt die Taste wieder an', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const uhr = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const klick = vi.fn();
    render(<Taste onClick={klick}>Auftrag erteilen</Taste>);
    const t = screen.getByRole('button', { name: 'Auftrag erteilen' });
    await userEvent.dblClick(t);
    expect(klick).toHaveBeenCalledTimes(1);

    uhr.mockReturnValue(1000 + UNGEWOEHNLICH_SPERRE_MS);
    await userEvent.click(t);
    expect(klick).toHaveBeenCalledTimes(2);
  });

  test('wiederholbar zählt jeder Druck, gesperrt keiner', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const klick = vi.fn();
    const taste = (gesperrt?: string) => (
      <Taste wiederholbar gesperrt={gesperrt} onClick={klick}>
        Dunkler
      </Taste>
    );
    const { rerender } = render(taste());
    await userEvent.tripleClick(screen.getByRole('button', { name: 'Dunkler' }));
    expect(klick).toHaveBeenCalledTimes(3);
    rerender(taste('dunkelste Stufe'));
    await userEvent.click(screen.getByRole('button', { name: 'Dunkler' }));
    expect(klick).toHaveBeenCalledTimes(3);
  });

  test.each([false, true])('gehaltenes Enter löst einmal aus, wiederholbar: %s', async (w) => {
    const klick = vi.fn();
    render(
      <Taste wiederholbar={w} onClick={klick}>
        Auftrag erteilen
      </Taste>,
    );
    await userEvent.tab();
    await userEvent.keyboard('{Enter>5/}');
    expect(klick).toHaveBeenCalledTimes(1);
  });

  test('läuft: Beschriftung und Fokus bleiben, ein Druck zählt nicht', async () => {
    const klick = vi.fn();
    const { rerender } = render(<Taste onClick={klick}>Verschieben</Taste>);
    const t = screen.getByRole('button', { name: 'Verschieben' });
    await userEvent.tab();
    rerender(
      <Taste laeuft onClick={klick}>
        Verschieben
      </Taste>,
    );
    expect(screen.getByRole('button', { name: 'Verschieben' })).toBe(t);
    expect(t).toHaveFocus();
    expect(t).toHaveAttribute('aria-busy', 'true');
    expect(t).toHaveAccessibleDescription('läuft');
    expect(t.textContent).toBe('Verschieben');
    await userEvent.click(t);
    expect(klick).not.toHaveBeenCalled();
  });

  test('läuft mit `laeuftText`: Er steht statt der Beschriftung da, der Name bleibt', async () => {
    const klick = vi.fn();
    const taste = (laeuft: boolean) => (
      <LebenslinieWurzel>
        <Taste laeuft={laeuft} laeuftText="Wird gespeichert" onClick={klick}>
          Sichern
        </Taste>
      </LebenslinieWurzel>
    );
    const { rerender } = render(taste(false));
    const t = screen.getByRole('button', { name: 'Sichern' });
    const text = screen.getByText('Wird gespeichert');
    // Sein Platz ist schon frei gehalten; sonst wüchse die Taste unter dem Finger.
    expect(text).not.toBeVisible();
    expect(getComputedStyle(text).display).not.toBe('none');
    expect(t).not.toHaveAccessibleDescription();
    rerender(taste(true));
    expect(screen.getByRole('button', { name: 'Sichern' })).toBe(t);
    expect(text).toBeVisible();
    expect(getComputedStyle(screen.getByText('Sichern')).opacity).toBe('0');
    expect(t).toHaveAccessibleDescription('Wird gespeichert');
    await userEvent.click(t);
    expect(klick).not.toHaveBeenCalled();
  });

  test('`platzText` hält Platz und gehört nicht zu ihrem Namen', () => {
    render(
      <LebenslinieWurzel>
        <Taste platzText="Zug mit 3 Fahrzeugen bilden" onClick={vi.fn()}>
          Zug bilden
        </Taste>
      </LebenslinieWurzel>,
    );
    expect(screen.getByRole('button', { name: 'Zug bilden' })).toBeInTheDocument();
    const platz = screen.getByText('Zug mit 3 Fahrzeugen bilden');
    expect(platz).not.toBeVisible();
    expect(getComputedStyle(platz).display).not.toBe('none');
  });

  test('wird die Taste gesperrt, behält sie den Fokus', async () => {
    const { rerender } = render(<Taste onClick={vi.fn()}>Verschieben</Taste>);
    await userEvent.tab();
    rerender(
      <Taste gesperrt="Ohne Verbindung" onClick={vi.fn()}>
        Verschieben
      </Taste>,
    );
    expect(screen.getByRole('button', { name: 'Verschieben' })).toHaveFocus();
  });

  test('ein Kürzel im Tooltip kostet die Taste keine Breite', () => {
    render(
      <Taste kuerzel="G" isKuerzelImTipp onClick={vi.fn()}>
        Gelesen
      </Taste>,
    );
    const taste = screen.getByRole('button', { name: 'Gelesen' });
    expect(taste).toHaveAttribute('title', 'Kürzel G');
    expect(taste).toHaveAttribute('aria-keyshortcuts', 'G');
    expect(taste.textContent).toBe('Gelesen');
  });

  test('das Kürzel steht da, gehört aber nicht zum Namen', () => {
    render(
      <Taste kuerzel="Strg+Enter" onClick={vi.fn()}>
        Eintragen
      </Taste>,
    );
    const t = screen.getByRole('button', { name: 'Eintragen' });
    expect(t).toHaveAttribute('aria-keyshortcuts', 'Control+Enter');
    expect(screen.getByText('Strg+Enter')).toBeVisible();
  });

  test('mit Finger und Handschuh steht kein Kürzel', () => {
    render(
      <LebenslinieWurzel hand="handschuh">
        <Taste kuerzel="N" onClick={vi.fn()}>
          Eintragen
        </Taste>
      </LebenslinieWurzel>,
    );
    expect(screen.getByText('N')).not.toBeVisible();
  });

  test('gefüllt ist nur die Haupttaste, gesperrt fällt die Füllung weg', () => {
    render(
      <LebenslinieWurzel>
        <Taste haupt onClick={vi.fn()}>
          Haupt
        </Taste>
        <Taste onClick={vi.fn()}>Neben</Taste>
        <Taste haupt gesperrt="Ohne Verbindung" onClick={vi.fn()}>
          Zu
        </Taste>
      </LebenslinieWurzel>,
    );
    const flaeche = (name: string) =>
      getComputedStyle(screen.getByRole('button', { name })).backgroundColor;
    expect(flaeche('Haupt')).toBe('rgb(21, 78, 132)');
    expect(flaeche('Neben')).toBe('rgb(227, 230, 233)');
    expect(flaeche('Zu')).toBe('rgba(0, 0, 0, 0)');
  });

  test('steht woanders Text zum Senden, ist auch die Haupttaste ruhig', () => {
    render(
      <TastenRuheContext value>
        <Taste haupt onClick={() => undefined}>
          Auftrag anlegen
        </Taste>
      </TastenRuheContext>,
    );
    expect(screen.getByRole('button')).not.toHaveClass('ll-taste-haupt');
  });

  test('ein Ziel ist so hoch, wie die Hand es braucht', () => {
    render(
      <LebenslinieWurzel hand="handschuh">
        <Taste onClick={vi.fn()}>Verschieben</Taste>
      </LebenslinieWurzel>,
    );
    expect(getComputedStyle(screen.getByRole('button')).minHeight).toBe('72px');
  });
});
