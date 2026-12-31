import { afterEach, describe, expect, test, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { Rueckfrage } from './Rueckfrage';

const FOLGE = '2 Einheiten kommen auf „ohne Abschnitt“.';
const probe = (
  onJa: () => void | Promise<void>,
  frage = 'Abschnitt Nord auflösen?',
  gesperrt?: string,
) => (
  <>
    <Rueckfrage taste="Nord auflösen" frage={frage} folge={FOLGE} gesperrt={gesperrt} onJa={onJa} />
    <button type="button">daneben</button>
  </>
);
const taste = (name: string) => screen.getByRole('button', { name });
const isZu = () => screen.queryByRole('button', { name: 'Behalten' }) === null;

afterEach(() => vi.restoreAllMocks());

describe('Rueckfrage', () => {
  test('nimmt 400 ms nichts an', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const uhr = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const ja = vi.fn();
    render(probe(ja));
    await userEvent.click(taste('Nord auflösen'));
    uhr.mockReturnValue(1000 + UNGEWOEHNLICH_SPERRE_MS - 1);
    await userEvent.click(taste('Nord auflösen'));
    await userEvent.click(taste('Behalten'));
    expect(ja).not.toHaveBeenCalled();
    expect(isZu()).toBe(false);

    uhr.mockReturnValue(1000 + 2 * UNGEWOEHNLICH_SPERRE_MS);
    await userEvent.click(taste('Nord auflösen'));
    expect(ja).toHaveBeenCalledTimes(1);
  });

  test('wo es nichts zu behalten gibt, heißt der Weg zurück anders', async () => {
    render(
      <Rueckfrage
        taste="Empfang bestätigen"
        frage="Empfang bestätigen?"
        folge="Endgültig."
        zurueckText="Abbrechen"
        onJa={vi.fn()}
      />,
    );
    await userEvent.click(taste('Empfang bestätigen'));
    expect(isZu()).toBe(true);
    await userEvent.click(taste('Abbrechen'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('die Taste wird zu „Behalten“, daneben stehen Frage und Folge', async () => {
    const ja = vi.fn();
    render(probe(ja));
    const ausloeser = taste('Nord auflösen');
    await userEvent.click(ausloeser);
    expect(taste('Behalten')).toBe(ausloeser);
    expect(ausloeser).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent(`Abschnitt Nord auflösen? ${FOLGE}`);
    await userEvent.click(taste('Behalten'));
    expect(isZu()).toBe(true);
    expect(ja).not.toHaveBeenCalled();
  });

  test('kommt die Folge erst nach der Frage, sperrt sie das Ausführen, und jede neue 400 ms', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const uhr = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const ja = vi.fn();
    const onFrage = vi.fn();
    const mitFolge = (folge: string, jaGesperrt?: string) => (
      <Rueckfrage
        taste="Nord auflösen"
        frage="Abschnitt Nord auflösen?"
        folge={folge}
        jaGesperrt={jaGesperrt}
        onFrage={onFrage}
        onJa={ja}
      />
    );
    const { rerender } = render(mitFolge('Wird geladen.', 'lädt'));
    expect(screen.queryByText('lädt')).toBeNull();
    await userEvent.click(taste('Nord auflösen'));
    expect(onFrage).toHaveBeenCalledTimes(1);
    uhr.mockReturnValue(9000);
    expect(taste('Nord auflösen')).toHaveAccessibleDescription('lädt');
    await userEvent.click(taste('Nord auflösen'));
    rerender(mitFolge(FOLGE));
    await userEvent.click(taste('Nord auflösen'));
    expect(ja).not.toHaveBeenCalled();
    uhr.mockReturnValue(9000 + 2 * UNGEWOEHNLICH_SPERRE_MS);
    await userEvent.click(taste('Nord auflösen'));
    expect(ja).toHaveBeenCalledTimes(1);
  });

  test('rückt Frage und Bestätigung ins Bild, auch eine nachgereichte', async () => {
    const gerueckt: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      gerueckt.push(this.textContent ?? '');
    };
    try {
      const mitFolge = (folge: string) => (
        <Rueckfrage taste="Nord auflösen" frage="Nord auflösen?" folge={folge} onJa={vi.fn()} />
      );
      const { rerender } = render(mitFolge('Folge wird geladen.'));
      expect(gerueckt).toEqual([]);
      await userEvent.click(taste('Nord auflösen'));
      rerender(mitFolge(FOLGE));
      rerender(mitFolge(FOLGE));
      // Zuletzt je die Bestätigung: Passt nicht alles ins Bild, steht sie da. Den Fokus bekommt sie nicht.
      expect(gerueckt).toEqual([
        'Nord auflösenBehalten',
        'Nord auflösen? Folge wird geladen.Nord auflösen',
        'Nord auflösen',
        'Nord auflösenBehalten',
        `Nord auflösen? ${FOLGE}Nord auflösen`,
        'Nord auflösen',
      ]);
      expect(taste('Behalten')).toHaveFocus();
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  test('das zweite Tippen an derselben Stelle trifft auch nichts, was dorthin gerückt ist', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const uhr = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const daneben = vi.fn();
    render(
      <>
        <Rueckfrage taste="Nord auflösen" frage="Nord auflösen?" folge={FOLGE} onJa={vi.fn()} />
        <button type="button" onClick={daneben}>
          daneben
        </button>
      </>,
    );
    const tippe = (name: string, clientX: number) => {
      const stelle = { bubbles: true, cancelable: true, clientX, clientY: 300 };
      taste(name).dispatchEvent(new MouseEvent('pointerdown', stelle));
      act(() => void taste(name).dispatchEvent(new MouseEvent('click', stelle)));
    };
    tippe('Nord auflösen', 100);
    tippe('daneben', 104);
    expect(daneben).not.toHaveBeenCalled();
    expect(isZu()).toBe(false);
    // Woanders, oder später an derselben Stelle, gilt der Druck.
    tippe('daneben', 200);
    expect(daneben).toHaveBeenCalledTimes(1);
    tippe('Nord auflösen', 100);
    uhr.mockReturnValue(1000 + 2 * UNGEWOEHNLICH_SPERRE_MS);
    tippe('daneben', 104);
    expect(daneben).toHaveBeenCalledTimes(2);
    expect(isZu()).toBe(true);
  });

  test('gehaltenes Enter fragt nur', async () => {
    const ja = vi.fn();
    render(probe(ja));
    await userEvent.tab();
    await userEvent.keyboard('{Enter>5/}');
    expect(isZu()).toBe(false);
    expect(ja).not.toHaveBeenCalled();
  });

  test('Esc schließt nur die Frage, der Fokus steht wieder auf der Taste', async () => {
    const aussen = vi.fn();
    const ja = vi.fn();
    render(<div onKeyDown={(e) => e.key === 'Escape' && aussen()}>{probe(ja)}</div>);
    await userEvent.click(taste('Nord auflösen'));
    await userEvent.tab();
    expect(taste('Nord auflösen')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(isZu()).toBe(true);
    expect(taste('Nord auflösen')).toHaveFocus();
    expect(aussen).not.toHaveBeenCalled();
    expect(ja).not.toHaveBeenCalled();
  });

  test('ein Klick daneben schließt die Frage', async () => {
    render(probe(vi.fn()));
    await userEvent.click(taste('Nord auflösen'));
    await userEvent.click(taste('daneben'));
    expect(isZu()).toBe(true);
    expect(taste('daneben')).toHaveFocus();
  });

  test('läuft: kein zweiter Druck, kein Schließen; abgelehnt steht der Grund dort', async () => {
    let scheitern: (grund: Error) => void = () => {};
    const ja = vi.fn(() => new Promise<void>((_, nein) => (scheitern = nein)));
    render(probe(ja));
    await userEvent.click(taste('Nord auflösen'));
    await userEvent.click(taste('Nord auflösen'));
    await userEvent.click(taste('Nord auflösen'));
    await userEvent.keyboard('{Escape}');
    await userEvent.click(taste('daneben'));
    expect(ja).toHaveBeenCalledTimes(1);
    expect(isZu()).toBe(false);
    scheitern(new Error('intern'));
    await waitFor(() =>
      expect(screen.getAllByRole('alert')[1]).toHaveTextContent('Aktion fehlgeschlagen'),
    );
    expect(taste('Nord auflösen')).not.toHaveAttribute('aria-busy');
  });

  test('gelungen schließt die Frage, der Fokus bleibt an der Taste', async () => {
    render(probe(() => Promise.resolve()));
    await userEvent.click(taste('Nord auflösen'));
    await userEvent.click(taste('Nord auflösen'));
    await waitFor(() => expect(isZu()).toBe(true));
    expect(taste('Nord auflösen')).toHaveFocus();
  });

  test('gilt nicht für eine andere Frage, die an ihre Stelle rückt', async () => {
    const { rerender } = render(probe(vi.fn()));
    await userEvent.click(taste('Nord auflösen'));
    rerender(probe(vi.fn(), 'Abschnitt Süd auflösen?'));
    expect(isZu()).toBe(true);
  });

  test('rückt eine andere Sache nach, während es läuft, steht eine Ablehnung trotzdem da', async () => {
    let scheitern: (grund: Error) => void = () => {};
    const ja = () => new Promise<void>((_, nein) => (scheitern = nein));
    const { rerender } = render(probe(ja));
    await userEvent.click(taste('Nord auflösen'));
    await userEvent.click(taste('Nord auflösen'));
    rerender(probe(ja, 'Abschnitt Süd auflösen?'));
    scheitern(new Error('intern'));
    // Mit der Sache, die sie betrifft; sonst läse sie sich wie eine zur neuen.
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Abschnitt Nord auflösen? Aktion fehlgeschlagen',
    );
    expect(isZu()).toBe(true);
    await userEvent.click(taste('Nord auflösen'));
    expect(screen.getByRole('alert')).toHaveTextContent('Abschnitt Süd auflösen?');
  });

  test('sagt, wann die Frage vom Schirm ist: nach „Behalten“ und nach dem Ausführen, nicht nach einer Ablehnung', async () => {
    const onZu = vi.fn();
    const onJa = vi.fn().mockRejectedValueOnce(new Error('belegt')).mockResolvedValue(undefined);
    render(<Rueckfrage taste="Auflösen" frage="Auflösen?" folge={FOLGE} onJa={onJa} onZu={onZu} />);
    await userEvent.click(taste('Auflösen'));
    await userEvent.click(taste('Behalten'));
    expect(onZu).toHaveBeenCalledTimes(1);
    await userEvent.click(taste('Auflösen'));
    await userEvent.click(taste('Auflösen'));
    expect(await screen.findByText('Aktion fehlgeschlagen')).toBeVisible();
    expect(onZu).toHaveBeenCalledTimes(1);
    await userEvent.click(taste('Auflösen'));
    await waitFor(() => expect(onZu).toHaveBeenCalledTimes(2));
  });

  test('gesperrt nennt den Grund und fragt nicht', async () => {
    render(probe(vi.fn(), undefined, 'Kein Schreibrecht'));
    expect(taste('Nord auflösen')).toHaveAccessibleDescription('Kein Schreibrecht');
    await userEvent.click(taste('Nord auflösen'));
    expect(isZu()).toBe(true);
  });

  test('läuft an derselben Sache noch etwas, wartet die Taste, und bei offener Frage das Ausführen', async () => {
    const ja = vi.fn();
    const frage = (wartet: boolean) => (
      <Rueckfrage
        taste="Nord auflösen"
        frage="Abschnitt Nord auflösen?"
        folge={FOLGE}
        wartet={wartet}
        onJa={ja}
      />
    );
    const { rerender } = render(frage(true));
    await userEvent.click(taste('Nord auflösen'));
    expect(isZu()).toBe(true);
    rerender(frage(false));
    await userEvent.click(taste('Nord auflösen'));
    rerender(frage(true));
    await userEvent.click(taste('Nord auflösen'));
    expect(ja).not.toHaveBeenCalled();
    await userEvent.click(taste('Behalten'));
    expect(isZu()).toBe(true);
  });

  test('kommt die Sperre bei offener Frage, bleibt nur „Behalten“', async () => {
    const ja = vi.fn();
    const { rerender } = render(probe(ja));
    await userEvent.click(taste('Nord auflösen'));
    rerender(probe(ja, undefined, 'Ohne Verbindung'));
    expect(taste('Nord auflösen')).toHaveAccessibleDescription('Ohne Verbindung');
    await userEvent.click(taste('Nord auflösen'));
    expect(ja).not.toHaveBeenCalled();
    await userEvent.click(taste('Behalten'));
    expect(isZu()).toBe(true);
  });

  test('`haupt`: gefüllt ist erst die fragende, dann nur die ausführende Taste', async () => {
    render(
      <Rueckfrage haupt taste="Empfang bestätigen" frage="Empfang?" folge={FOLGE} onJa={vi.fn()} />,
    );
    expect(taste('Empfang bestätigen')).toHaveClass('ll-taste-haupt');
    await userEvent.click(taste('Empfang bestätigen'));
    expect(taste('Behalten')).not.toHaveClass('ll-taste-haupt');
    expect(taste('Empfang bestätigen')).toHaveClass('ll-taste-haupt');
  });
});
