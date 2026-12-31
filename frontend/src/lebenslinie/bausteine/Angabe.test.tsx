import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  setzeUngewoehnlichSperre,
  UNGEWOEHNLICH_SPERRE_MS,
} from '../../components/ungewoehnlichRiegel';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Angabe, AngabeKonflikt } from './Angabe';

const ABSCHNITTE = [
  { wert: '1', text: 'Nord' },
  { wert: '2', text: 'Logistik' },
];

type Uebernehmen = (neu: string | null, gesehen: string | null) => Promise<void>;
const speichern = () => vi.fn<Uebernehmen>(() => Promise.resolve());

const wert = (name: string | RegExp) => screen.getByRole('button', { name });
const feld = () => screen.getByRole('textbox', { name: 'Aufgabe' });
const taste = (name: string) => screen.getByRole('button', { name });

beforeAll(() => applyLebenslinieCss('Angabe', 'Nummern', 'Taste'));
afterEach(() => vi.restoreAllMocks());

describe('Angabe', () => {
  test('schickt neuen und gesehenen Wert', async () => {
    const uebernehmen = speichern();
    render(<Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={uebernehmen} />);
    await userEvent.click(wert('Aufgabe Betreuung'));
    expect(feld()).toHaveFocus();
    await userEvent.clear(feld());
    await userEvent.type(feld(), 'Suche{Enter}');
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith('Suche', 'Betreuung');
    await waitFor(() => expect(wert(/^Aufgabe/)).toHaveFocus());
  });

  test('zeigt geschlossen die Anzeige, schickt aber den gesehenen Wert', async () => {
    const uebernehmen = speichern();
    render(
      <Angabe
        name="Abschnitt"
        wert="1"
        anzeige="Nord, führt ihn"
        optionen={ABSCHNITTE}
        onUebernehmen={uebernehmen}
      />,
    );
    await userEvent.click(wert('Abschnitt Nord, führt ihn'));
    await userEvent.click(screen.getByRole('radio', { name: 'Logistik' }));
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith('2', '1');
  });

  test('eine Ablehnung rollt ins Bild, denn sie steht unter allen Möglichkeiten', async () => {
    const gerollt: string[] = [];
    Element.prototype.scrollIntoView = function (this: Element) {
      gerollt.push(this.textContent);
    };
    try {
      render(
        <Angabe
          name="Abschnitt"
          wert="1"
          optionen={ABSCHNITTE}
          onUebernehmen={() => Promise.reject(new Error('Serverfehler'))}
        />,
      );
      await userEvent.click(wert('Abschnitt Nord'));
      await userEvent.click(screen.getByRole('radio', { name: 'Logistik' }));
      const grund = await screen.findByRole('alert');
      expect(gerollt[gerollt.length - 1]).toBe(grund.textContent);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    }
  });

  test('gesehen ist der Wert beim Öffnen, auch wenn sich die Sache darunter ändert', async () => {
    const uebernehmen = speichern();
    const { rerender } = render(
      <Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={uebernehmen} />,
    );
    await userEvent.click(wert('Aufgabe Betreuung'));
    rerender(<Angabe name="Aufgabe" wert="Logistik" onUebernehmen={uebernehmen} />);
    await userEvent.type(feld(), ' Nord');
    await userEvent.click(taste('Übernehmen'));
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith('Betreuung Nord', 'Betreuung');
  });

  test('bei 409 steht „Von Meyer um 1412 geändert: Logistik“ am Feld und das Getippte bleibt', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    const uhr = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const uebernehmen = speichern().mockRejectedValueOnce(
      new AngabeKonflikt({ wert: 'Logistik', von: 'Meyer', um: '1412' }),
    );
    render(<Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={uebernehmen} />);
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.clear(feld());
    await userEvent.type(feld(), 'Suche{Enter}');
    await waitFor(() =>
      expect(feld()).toHaveAccessibleDescription('Von Meyer um 1412 geändert: Logistik'),
    );
    expect(feld()).toHaveValue('Suche');

    // Ein zweites Enter, bevor jemand den fremden Wert lesen konnte, überschreibt ihn nicht.
    await userEvent.keyboard('{Enter}');
    expect(uebernehmen).toHaveBeenCalledTimes(1);

    // Danach überschreibt ein bewusster Druck, und gesehen ist jetzt der fremde Wert.
    uhr.mockReturnValue(1000 + UNGEWOEHNLICH_SPERRE_MS);
    await userEvent.click(taste('Trotzdem übernehmen'));
    expect(uebernehmen).toHaveBeenLastCalledWith('Suche', 'Logistik');
    expect(uebernehmen).toHaveBeenCalledTimes(2);
  });

  test('jede andere Ablehnung steht am Feld, gesehen bleibt', async () => {
    const uebernehmen = speichern().mockRejectedValueOnce(new Error('intern'));
    render(<Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={uebernehmen} />);
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.type(feld(), ' Nord{Enter}');
    await waitFor(() => expect(feld()).toHaveAccessibleDescription('Aktion fehlgeschlagen'));
    await userEvent.click(taste('Übernehmen'));
    expect(uebernehmen).toHaveBeenLastCalledWith('Betreuung Nord', 'Betreuung');
  });

  test('Tab und Klick daneben übernehmen nicht, Esc stellt den alten Wert zurück', async () => {
    const uebernehmen = speichern();
    const escDaneben = vi.fn();
    render(
      // Steht für die Akte, die bei Esc schließt.
      <div onKeyDown={(e) => e.key === 'Escape' && escDaneben()}>
        <Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={uebernehmen} />
        <p>daneben</p>
      </div>,
    );
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.type(feld(), ' Nord');
    await userEvent.tab();
    await userEvent.click(screen.getByText('daneben'));
    expect(feld()).toHaveValue('Betreuung Nord');
    await userEvent.click(feld());
    await userEvent.keyboard('{Escape}');
    expect(wert('Aufgabe Betreuung')).toHaveFocus();
    expect(uebernehmen).not.toHaveBeenCalled();
    expect(escDaneben).not.toHaveBeenCalled();
  });

  test('unverändert übernommen schickt nichts, geleert schickt null', async () => {
    const uebernehmen = speichern();
    render(<Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={uebernehmen} />);
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.keyboard('{Enter}');
    expect(wert('Aufgabe Betreuung')).toBeVisible();
    expect(uebernehmen).not.toHaveBeenCalled();
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.clear(feld());
    await userEvent.keyboard('{Enter}');
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith(null, 'Betreuung');
  });

  test('was während des Sendens getippt wird, bleibt offen', async () => {
    let fertig = () => {};
    const uebernehmen = vi.fn<Uebernehmen>(() => new Promise((ok) => (fertig = ok)));
    render(<Angabe name="Aufgabe" wert={null} onUebernehmen={uebernehmen} />);
    await userEvent.click(wert('Aufgabe eintragen'));
    await userEvent.type(feld(), 'Suche{Enter} Nord{Enter}');
    expect(uebernehmen).toHaveBeenCalledTimes(1);
    fertig();
    await waitFor(() => expect(taste('Übernehmen')).not.toHaveAttribute('aria-busy'));
    expect(feld()).toHaveValue('Suche Nord');
    await userEvent.click(taste('Übernehmen'));
    expect(uebernehmen).toHaveBeenLastCalledWith('Suche Nord', 'Suche');
  });

  test('eine Wahl gilt mit dem Antippen', async () => {
    const uebernehmen = speichern();
    function Probe() {
      const [abschnitt, setAbschnitt] = useState<string | null>('1');
      return (
        <Angabe
          name="Abschnitt"
          wert={abschnitt}
          optionen={ABSCHNITTE}
          onUebernehmen={async (neu, gesehen) => {
            await uebernehmen(neu, gesehen);
            setAbschnitt(neu);
          }}
        />
      );
    }
    render(<Probe />);
    await userEvent.click(wert('Abschnitt Nord'));
    expect(screen.getByRole('radio', { name: 'Nord' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Übernehmen' })).toBeNull();
    await userEvent.click(screen.getByRole('radio', { name: 'Logistik' }));
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith('2', '1');
    expect(await screen.findByRole('button', { name: 'Abschnitt Logistik' })).toHaveFocus();
  });

  test('ein Doppelklick auf den Wert öffnet die Wahl, wählt aber nichts', async () => {
    setzeUngewoehnlichSperre(UNGEWOEHNLICH_SPERRE_MS);
    vi.spyOn(performance, 'now').mockReturnValue(1000);
    const uebernehmen = speichern();
    render(<Angabe name="Abschnitt" wert="1" optionen={ABSCHNITTE} onUebernehmen={uebernehmen} />);
    await userEvent.click(wert('Abschnitt Nord'));
    await userEvent.click(screen.getByRole('radio', { name: 'Logistik' }));
    expect(uebernehmen).not.toHaveBeenCalled();
  });

  test('bei einer Wahl nennt der Konflikt den Text der Möglichkeit', async () => {
    const uebernehmen = speichern().mockRejectedValueOnce(new AngabeKonflikt({ wert: '2' }));
    render(
      <Angabe name="Abschnitt" wert={null} optionen={ABSCHNITTE} onUebernehmen={uebernehmen} />,
    );
    await userEvent.click(wert('Abschnitt eintragen'));
    await userEvent.click(screen.getByRole('radio', { name: 'Nord' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Inzwischen geändert: Logistik');
    expect(screen.getByRole('radio', { name: 'Logistik' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Nord' }));
    expect(uebernehmen).toHaveBeenLastCalledWith('1', '2');
  });

  test('ist der letzte Versuch überholt, geht die Ablehnung samt offener Wahl, eine laufende bleibt', async () => {
    let lehneAb!: (e: Error) => void;
    const uebernehmen = speichern()
      .mockRejectedValueOnce(new Error('intern'))
      .mockImplementationOnce(() => new Promise<void>((_, nein) => (lehneAb = nein)));
    const angabe = (ueberholt: number) => (
      <Angabe
        name="Abschnitt"
        wert="1"
        optionen={ABSCHNITTE}
        ueberholt={ueberholt}
        onUebernehmen={uebernehmen}
      />
    );
    const { rerender } = render(angabe(0));
    await userEvent.click(wert('Abschnitt Nord'));
    await userEvent.click(screen.getByRole('radio', { name: 'Logistik' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Aktion fehlgeschlagen');
    rerender(angabe(1));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(wert('Abschnitt Nord')).toHaveFocus();

    await userEvent.click(wert('Abschnitt Nord'));
    rerender(angabe(2));
    await userEvent.click(screen.getByRole('radio', { name: 'Logistik' }));
    rerender(angabe(3));
    expect(screen.getByRole('radio', { name: 'Logistik' })).toBeChecked();
    lehneAb(new Error('intern'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Aktion fehlgeschlagen');
  });

  test('gesperrt nennt den Grund, bleibt mit Tab erreichbar und öffnet nicht', async () => {
    render(
      <Angabe name="Aufgabe" wert={null} gesperrt="Ohne Verbindung" onUebernehmen={speichern()} />,
    );
    await userEvent.tab();
    const w = wert('Aufgabe ohne Angabe');
    expect(w).toHaveFocus();
    expect(w).toHaveAttribute('aria-disabled', 'true');
    expect(w).toHaveAccessibleDescription('Ohne Verbindung');
    await userEvent.click(w);
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  test('geht das Netz beim Tippen weg, bleibt das Getippte und Übernehmen ist gesperrt', async () => {
    const uebernehmen = speichern();
    const { rerender } = render(
      <Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={uebernehmen} />,
    );
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.type(feld(), ' Nord');
    rerender(
      <Angabe
        name="Aufgabe"
        wert="Betreuung"
        gesperrt="Ohne Verbindung"
        onUebernehmen={uebernehmen}
      />,
    );
    await userEvent.keyboard('{Enter}');
    await userEvent.type(feld(), ' West');
    expect(feld()).toHaveValue('Betreuung Nord');
    // Der Grund steht einmal da, an der Taste; das Feld nennt ihn beim Vorlesen.
    expect(taste('Übernehmen')).toHaveAccessibleDescription('Ohne Verbindung');
    expect(feld()).toHaveAccessibleDescription('Ohne Verbindung');
    const gruende = screen.getAllByText('Ohne Verbindung');
    expect(gruende.filter((g) => !g.hidden)).toHaveLength(1);
    expect(uebernehmen).not.toHaveBeenCalled();
  });

  test('solange die Akte speichert, nimmt sie nichts an, offen wie geschlossen, und nichts rückt', async () => {
    const uebernehmen = speichern();
    const seite = (laeuft: boolean) => (
      <>
        <Angabe name="Aufgabe" wert="Betreuung" laeuft={laeuft} onUebernehmen={uebernehmen} />
        <Angabe name="Ort" wert={null} laeuft={laeuft} onUebernehmen={uebernehmen} />
        <Angabe
          name="Abschnitt"
          wert="1"
          laeuft={laeuft}
          optionen={ABSCHNITTE}
          onUebernehmen={uebernehmen}
        />
      </>
    );
    const { rerender } = render(seite(false));
    await userEvent.click(wert('Abschnitt Nord'));
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.type(feld(), ' Nord');
    rerender(seite(true));
    await userEvent.type(feld(), ' West{Enter}');
    expect(feld()).toHaveValue('Betreuung Nord');
    await userEvent.click(taste('Übernehmen'));
    await userEvent.click(wert('Ort eintragen'));
    expect(screen.queryByRole('textbox', { name: 'Ort' })).toBeNull();
    // Die offene Wahl klappt nicht zu, sonst rückte alles darunter.
    await userEvent.click(screen.getByRole('radio', { name: 'Logistik' }));
    expect(uebernehmen).not.toHaveBeenCalled();
    for (const ziel of [feld(), wert('Ort eintragen'), screen.getByRole('radio', { name: 'Nord' })])
      expect(ziel).toHaveAccessibleDescription('Wird gespeichert');
    expect(taste('Übernehmen')).toHaveAccessibleDescription('läuft');
    for (const grund of screen.getAllByText('Wird gespeichert')) expect(grund).not.toBeVisible();
  });

  test('von zwei begonnenen Angaben ist nur die mit der letzten Eingabe gefüllt', async () => {
    const angaben = (gesperrt?: string) => (
      <>
        <Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={speichern()} />
        <Angabe name="Ort" wert="Halle" gesperrt={gesperrt} onUebernehmen={speichern()} />
      </>
    );
    const { rerender } = render(angaben());
    const gefuellt = () =>
      screen
        .getAllByRole('button', { name: 'Übernehmen' })
        .map((t) => t.classList.contains('ll-taste-haupt'));
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.type(feld(), ' Nord');
    await userEvent.click(wert('Ort Halle'));
    expect(gefuellt()).toEqual([true, false]);
    const ort = screen.getByRole('textbox', { name: 'Ort' });
    await userEvent.type(ort, ' 2');
    expect(gefuellt()).toEqual([false, true]);
    await userEvent.type(feld(), ' West');
    expect(gefuellt()).toEqual([true, false]);
    await userEvent.type(ort, '3');
    // Gesperrt lässt sie sich nicht übernehmen, die andere schon.
    rerender(angaben('Ohne Verbindung'));
    expect(gefuellt()).toEqual([true, false]);
    rerender(angaben());
    await userEvent.type(ort, '4');
    // Wieder wie vorher heißt nicht begonnen; dann zählt die andere.
    await userEvent.clear(ort);
    await userEvent.type(ort, 'Halle');
    expect(gefuellt()).toEqual([true, false]);
    await userEvent.type(ort, ' 2{Escape}');
    expect(gefuellt()).toEqual([true]);
  });

  test('eine Nummer im Namen bricht nicht um, lange Wörter schon', () => {
    render(
      <LebenslinieWurzel>
        <Angabe name="Musterstadt 19-1" wert="S4" onUebernehmen={speichern()} />
      </LebenslinieWurzel>,
    );
    expect(wert('Musterstadt 19-1 S4')).toBeVisible();
    expect(getComputedStyle(screen.getByText('19-1')).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(screen.getByText(/Musterstadt/)).whiteSpace).not.toBe('nowrap');
  });

  test('zwei Angaben untereinander halten den Abstand der Hand', () => {
    render(
      <LebenslinieWurzel hand="handschuh">
        <Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={speichern()} />
      </LebenslinieWurzel>,
    );
    const zeile = getComputedStyle(wert('Aufgabe Betreuung').closest('.ll-angabe')!);
    expect([zeile.paddingTop, zeile.paddingBottom]).toEqual(['8px', '8px']);
  });
});

describe('Angabe mit Prüfung, Absatz und Hinweis', () => {
  test('was nicht gilt, geht nicht hinaus; der Grund steht am Feld, das Getippte bleibt', async () => {
    const uebernehmen = speichern();
    render(
      <Angabe
        name="Aufgabe"
        wert="Betreuung"
        pruefe={(neu) => (neu === null ? 'Aufgabe fehlt' : undefined)}
        onUebernehmen={uebernehmen}
      />,
    );
    await userEvent.click(wert('Aufgabe Betreuung'));
    await userEvent.clear(feld());
    await userEvent.type(feld(), '{Enter}');
    expect(uebernehmen).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Aufgabe fehlt');
    expect(feld()).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(feld(), 'Suche{Enter}');
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith('Suche', 'Betreuung');
  });

  test('mehrzeilig bricht Enter um, Strg+Enter übernimmt', async () => {
    const uebernehmen = speichern();
    render(<Angabe name="Aufgabe" wert={null} mehrzeilig onUebernehmen={uebernehmen} />);
    await userEvent.click(wert('Aufgabe eintragen'));
    await userEvent.type(feld(), 'eins{Enter}zwei');
    expect(uebernehmen).not.toHaveBeenCalled();
    await userEvent.type(feld(), '{Control>}{Enter}{/Control}');
    expect(uebernehmen).toHaveBeenCalledExactlyOnceWith('eins\nzwei', null);
  });

  test('meldet Öffnen und Schließen und zeigt einen Hinweis, offen wie geschlossen', async () => {
    const offen = vi.fn<(isOffen: boolean) => void>();
    render(
      <Angabe
        name="Aufgabe"
        wert="Betreuung"
        hinweis="Wird gerade bearbeitet von Meyer"
        onOffen={offen}
        onUebernehmen={speichern()}
      />,
    );
    expect(wert('Aufgabe Betreuung')).toHaveAccessibleDescription(/von Meyer/);
    await userEvent.click(wert('Aufgabe Betreuung'));
    expect(offen).toHaveBeenLastCalledWith(true);
    expect(screen.getByText(/von Meyer/)).toBeVisible();
    await userEvent.keyboard('{Escape}');
    expect(offen).toHaveBeenLastCalledWith(false);
  });
});
