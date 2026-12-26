import { beforeAll, describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { applyLebenslinieCss, LebenslinieWurzel } from '../../test/lebenslinieCss';
import { Stand } from './Stand';
import { Taste } from './Taste';
import { Zuerst } from './Zuerst';

beforeAll(() => applyLebenslinieCss('Zuerst'));

const zeilen = (anzahl: number) =>
  Array.from({ length: anzahl }, (_, i) => ({
    stand: <Stand art="handeln">überfällig</Stand>,
    text: `Gruppe ${i + 1}`,
    seit: '1840',
    taste: <Taste onClick={() => {}}>{`Gruppe ${i + 1} eintragen`}</Taste>,
  }));

const sichtbar = () =>
  screen
    .queryAllByRole('listitem')
    .map((z) => /Gruppe \d+/.exec(z.textContent ?? '')?.[0])
    .join(', ');

describe('Zuerst', () => {
  test('zeigt höchstens drei und nennt den Rest', async () => {
    render(
      <LebenslinieWurzel>
        <Zuerst zeilen={zeilen(5)} />
      </LebenslinieWurzel>,
    );
    expect(screen.getByRole('heading', { name: 'Offen 5' })).toBeVisible();
    expect(sichtbar()).toBe('Gruppe 1, Gruppe 2, Gruppe 3');
    const rest = screen.getByRole('button', { name: '2 weitere' });
    expect(rest).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(rest);
    expect(sichtbar()).toBe('Gruppe 1, Gruppe 2, Gruppe 3, Gruppe 4, Gruppe 5');
    expect(screen.getByRole('button', { name: 'Weniger zeigen' })).toHaveFocus();
  });

  test('mit Handschuh steht eine Zeile, der Rest als Zahl', async () => {
    render(
      <LebenslinieWurzel hand="handschuh">
        <Zuerst zeilen={zeilen(3)} />
      </LebenslinieWurzel>,
    );
    expect(sichtbar()).toBe('Gruppe 1');
    await userEvent.click(screen.getByRole('button', { name: '2 weitere' }));
    expect(sichtbar()).toBe('Gruppe 1, Gruppe 2, Gruppe 3');
  });

  test('die Taste nimmt höchstens die halbe Breite, damit der Satz lesbar bleibt', () => {
    render(
      <LebenslinieWurzel>
        <Zuerst zeilen={zeilen(1)} />
      </LebenslinieWurzel>,
    );
    expect(getComputedStyle(screen.getByRole('list')).gridTemplateColumns).toBe(
      'auto minmax(0px, 1fr) fit-content(50%)',
    );
  });

  test('bis drei Zeilen steht kein Rest', () => {
    render(
      <LebenslinieWurzel>
        <Zuerst zeilen={zeilen(3)} />
      </LebenslinieWurzel>,
    );
    expect(screen.queryByRole('button', { name: /weitere/ })).toBeNull();
    expect(screen.getAllByText('seit 1840')).toHaveLength(3);
  });

  test('ohne Offenes fehlt der Anbau ganz', () => {
    const { container } = render(<Zuerst zeilen={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  test('solange es lädt, steht das da und behauptet keine Zahl', () => {
    render(
      <LebenslinieWurzel>
        <Zuerst zeilen={[]} laedt />
      </LebenslinieWurzel>,
    );
    expect(screen.getByRole('heading', { name: 'Offen —' })).toBeVisible();
    expect(screen.getByText('lädt')).toBeVisible();
    expect(screen.queryByRole('list')).toBeNull();
  });

  test('zeigt beim Laden, was schon bekannt ist, als Mindestwert', () => {
    render(
      <LebenslinieWurzel>
        <Zuerst zeilen={zeilen(2)} laedt />
      </LebenslinieWurzel>,
    );
    expect(screen.getByRole('heading', { name: 'Offen mind. 2' })).toBeVisible();
    expect(screen.getByText('lädt')).toBeVisible();
    expect(sichtbar()).toBe('Gruppe 1, Gruppe 2');
  });

  test('was daneben steht, bleibt auch ohne Offenes dasselbe', () => {
    const { rerender } = render(<Zuerst zeilen={zeilen(1)} daneben={<button>Zahlen</button>} />);
    const daneben = screen.getByRole('button', { name: 'Zahlen' });
    rerender(<Zuerst zeilen={[]} daneben={<button>Zahlen</button>} />);
    expect(screen.getByRole('button', { name: 'Zahlen' })).toBe(daneben);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
  });
});
