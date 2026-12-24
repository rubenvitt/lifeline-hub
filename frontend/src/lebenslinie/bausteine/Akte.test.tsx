import { useState } from 'react';
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
});
