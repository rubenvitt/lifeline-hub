import { StrictMode, useRef, useState } from 'react';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { createPortal } from 'react-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Akte } from './Akte';
import { Angabe } from './Angabe';
import { Taste } from './Taste';

function Probe() {
  const [offen, setOffen] = useState<string | null>(null);
  return (
    <>
      {['San-Zug', 'Logistiktrupp'].map((name) => (
        <button key={name} type="button" onClick={() => setOffen(name)}>
          {name}
        </button>
      ))}
      {offen && (
        <Akte
          key={offen}
          titel={offen}
          kopf="Sanitätsdienst, 0/1/5//6"
          onSchliessen={() => setOffen(null)}
          fuss={<Taste onClick={vi.fn()}>Rückmeldung eintragen</Taste>}
        >
          <Angabe name="Aufgabe" wert="Betreuung" onUebernehmen={() => Promise.resolve()} />
        </Akte>
      )}
    </>
  );
}

beforeAll(() => applyLebenslinieCss('Taste', 'Akte'));

const taste = (name: string) => screen.getByRole('button', { name });
const akte = (name: string) => screen.queryByRole('complementary', { name });

describe('Akte', () => {
  test('Esc schließt, der Fokus kehrt zum Auslöser zurück', async () => {
    render(<Probe />);
    await userEvent.click(taste('San-Zug'));
    expect(akte('San-Zug')).toHaveFocus();
    expect(akte('San-Zug')).toHaveTextContent('Sanitätsdienst, 0/1/5//6');
    await userEvent.tab();
    await userEvent.keyboard('{Escape}');
    expect(akte('San-Zug')).toBeNull();
    expect(taste('San-Zug')).toHaveFocus();
  });

  test('der Rahmen um die Akte steht nur, wo jemand mit der Tastatur arbeitet', async () => {
    render(<Probe />);
    await userEvent.click(taste('San-Zug'));
    expect(akte('San-Zug')).toHaveFocus();
    const isRahmenAn = () => document.documentElement.hasAttribute('data-mit-tasten');
    expect(isRahmenAn()).toBe(false);
    await userEvent.keyboard('{Escape}');
    await userEvent.keyboard('{Enter}');
    expect(akte('San-Zug')).toHaveFocus();
    expect(isRahmenAn()).toBe(true);
    await userEvent.click(akte('San-Zug')!);
    expect(isRahmenAn()).toBe(false);
  });

  test('das erste Ziel für Tab springt zu den Tasten des Fußes', async () => {
    render(<Probe />);
    await userEvent.click(taste('San-Zug'));
    await userEvent.tab();
    expect(taste('Zu den Tasten')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(taste('Rückmeldung eintragen')).toHaveFocus();
  });

  test('ohne Fuß gibt es keinen Sprung', () => {
    render(
      <Akte titel="San-Zug" kopf={null} onSchliessen={vi.fn()} fuss={null}>
        Inhalt
      </Akte>,
    );
    expect(screen.queryByRole('button', { name: 'Zu den Tasten' })).toBeNull();
  });

  test('auch im StrictMode, der den Effekt beim Öffnen zweimal laufen lässt', async () => {
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );
    await userEvent.click(taste('San-Zug'));
    expect(akte('San-Zug')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(taste('San-Zug')).toHaveFocus();
  });

  test('gefüllt ist nur die begonnene Eingabe, Gesperrtes bekommt nie eine Fläche', () => {
    const seite = (inhalt: string | undefined, fuss: string | undefined) => (
      <LebenslinieWurzel>
        <Akte
          titel="San-Zug"
          kopf={null}
          onSchliessen={vi.fn()}
          fuss={
            <Taste haupt gesperrt={fuss} onClick={vi.fn()}>
              Rückmeldung eintragen
            </Taste>
          }
        >
          <Taste haupt gesperrt={inhalt} onClick={vi.fn()}>
            Übernehmen
          </Taste>
        </Akte>
      </LebenslinieWurzel>
    );
    const flaechen = () =>
      ['Übernehmen', 'Rückmeldung eintragen'].map(
        (name) => getComputedStyle(taste(name)).backgroundColor,
      );
    const { rerender } = render(seite(undefined, undefined));
    const [gefuellt, zurueckgetreten] = flaechen();
    expect(zurueckgetreten).not.toBe(gefuellt);
    rerender(seite(undefined, 'Kein Schreibrecht'));
    expect(flaechen()).toEqual([gefuellt, 'rgba(0, 0, 0, 0)']);
    rerender(seite('Ohne Verbindung', undefined));
    expect(flaechen()).toEqual(['rgba(0, 0, 0, 0)', gefuellt]);
  });

  test('„Schließen“ tut dasselbe', async () => {
    render(<Probe />);
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Schließen'));
    expect(akte('San-Zug')).toBeNull();
    expect(taste('San-Zug')).toHaveFocus();
  });

  test('wechselt die Sache, gilt der neue Auslöser', async () => {
    render(<Probe />);
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Logistiktrupp'));
    expect(akte('Logistiktrupp')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(taste('Logistiktrupp')).toHaveFocus();
  });

  test('schließt sie sich, während woanders gearbeitet wird, bleibt der Fokus dort', async () => {
    const seite = (offen: boolean) => (
      <>
        <button type="button">Auslöser</button>
        <input aria-label="Suche" />
        {offen && (
          <Akte titel="San-Zug" kopf={null} fuss={null} onSchliessen={vi.fn()}>
            Inhalt
          </Akte>
        )}
      </>
    );
    const { rerender } = render(seite(false));
    await userEvent.click(taste('Auslöser'));
    rerender(seite(true));
    const suche = screen.getByRole('textbox', { name: 'Suche' });
    await userEvent.click(suche);
    rerender(seite(false));
    expect(akte('San-Zug')).toBeNull();
    expect(suche).toHaveFocus();
  });

  test('Esc in einer offenen Angabe schließt nur die Angabe', async () => {
    render(<Probe />);
    await userEvent.click(taste('San-Zug'));
    await userEvent.click(taste('Aufgabe Betreuung'));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(akte('San-Zug')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(akte('San-Zug')).toBeNull();
  });

  test('beim Schließen rollt die Seite nicht zum Auslöser', async () => {
    render(<Probe />);
    await userEvent.click(taste('San-Zug'));
    const focus = vi.spyOn(taste('San-Zug'), 'focus');
    await userEvent.keyboard('{Escape}');
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  // Safari auf dem iPad gibt einer Taste beim Tippen keinen Fokus; `fireEvent.click` auch nicht.
  test('auch ein Auslöser, der beim Tippen keinen Fokus bekam, hat ihn danach', async () => {
    render(<Probe />);
    fireEvent.click(taste('San-Zug'));
    expect(akte('San-Zug')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(taste('San-Zug')).toHaveFocus();
    fireEvent.click(taste('Logistiktrupp'));
    fireEvent.click(taste('Schließen'));
    expect(taste('Logistiktrupp')).toHaveFocus();
  });

  test('ein genannter Auslöser geht dem gedrückten vor', async () => {
    function MitKnopf() {
      const knopf = useRef<HTMLButtonElement>(null);
      const [offen, setOffen] = useState(false);
      return (
        <>
          <button ref={knopf} type="button">
            Bereich
          </button>
          <button type="button" onClick={() => setOffen(true)}>
            Öffnen
          </button>
          {offen && (
            <Akte
              titel="San-Zug"
              kopf={null}
              fuss={null}
              ausloeser={knopf}
              onSchliessen={() => setOffen(false)}
            >
              Inhalt
            </Akte>
          )}
        </>
      );
    }
    render(<MitKnopf />);
    await userEvent.click(taste('Öffnen'));
    await userEvent.keyboard('{Escape}');
    expect(taste('Bereich')).toHaveFocus();
  });

  test('Esc in einem Fenster, das aus der Akte aufging, gehört dem Fenster', async () => {
    const onSchliessen = vi.fn();
    render(
      <Akte titel="San-Zug" kopf={null} fuss={null} onSchliessen={onSchliessen}>
        {createPortal(<input aria-label="Suche" />, document.body)}
      </Akte>,
    );
    await userEvent.type(screen.getByLabelText('Suche'), '{Escape}');
    expect(onSchliessen).not.toHaveBeenCalled();
  });
});
