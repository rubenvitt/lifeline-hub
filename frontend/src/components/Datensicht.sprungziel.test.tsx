import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Key, ReactElement } from 'react';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { renderMitProviders as renderMitBasisProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import Datensicht, { spaltenFuer, type Kartenplan } from './Datensicht';

/**
 * Sprungziel der Datensicht (LLH-2473, `frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“):
 * Führt ein Deeplink auf eine Zeile, die Suche oder Filter verbergen, sagt die Sicht das und bietet
 * „<name> zeigen“ an (setzt Suche und Filter zurück), statt ins Leere zu springen. Der Hinweis gilt dem Sprung, nicht der
 * Zeile: ist das Ziel einmal sichtbar, meldet ein späterer Filter nichts mehr.
 */

function renderMitProviders(ui: ReactElement) {
  const ergebnis = renderMitBasisProviders(<CommandPaletteProvider>{ui}</CommandPaletteProvider>);
  return {
    ...ergebnis,
    rerender: (naechstes: ReactElement) =>
      ergebnis.rerender(<CommandPaletteProvider>{naechstes}</CommandPaletteProvider>),
  };
}

interface Person {
  id: number;
  name: string;
}

const personen: Person[] = [
  { id: 1, name: 'Anna' },
  { id: 2, name: 'Bert' },
];

const spalten = spaltenFuer<Person>()([
  { key: 'name', title: 'Name', dataIndex: 'name', immerSichtbar: true },
]);
type SpaltenKey = (typeof spalten)[number]['key'];
const karte: Kartenplan<Person, SpaltenKey> = { art: 'plan', titel: { spalte: 'name' } };

function Sicht({ ziel }: { ziel?: { schluessel: Key; name: string } | null }) {
  return (
    <Datensicht<Person, SpaltenKey>
      bezeichnung="Personen"
      spalten={spalten}
      daten={personen}
      zeilenSchluessel="id"
      karte={karte}
      form="tabelle"
      suche={{ platzhalter: 'Name' }}
      sprungziel={ziel}
    />
  );
}

const suche = () => screen.getByRole('searchbox', { name: 'Suche in Personen' });
const hinweis = () => screen.queryByText('Bert ist vom Filter verborgen');

describe('Datensicht-Sprungziel (LLH-2473)', () => {
  beforeEach(() => setzeViewportBreite(1440));

  it('verbirgt die Suche das Ziel, nennt ein Hinweis es; „Bert zeigen“ setzt die Suche zurück', async () => {
    const { rerender } = renderMitProviders(<Sicht />);
    fireEvent.change(suche(), { target: { value: 'Anna' } });
    await waitFor(() => expect(screen.queryByText('Bert')).toBeNull());
    rerender(<Sicht ziel={{ schluessel: 2, name: 'Bert' }} />);
    const leiste = (await screen.findByText('Bert ist vom Filter verborgen')).closest(
      '[role="status"]',
    );
    expect(leiste).not.toBeNull();
    await userEvent.click(
      within(leiste as HTMLElement).getByRole('button', { name: 'Bert zeigen' }),
    );
    expect(await screen.findByText('Bert')).toBeInTheDocument();
    expect(suche()).toHaveValue('');
    expect(hinweis()).toBeNull();
  });

  it('ein sichtbares Ziel bekommt keinen Hinweis, auch nicht durch einen späteren Filter', async () => {
    const { rerender } = renderMitProviders(<Sicht />);
    rerender(<Sicht ziel={{ schluessel: 2, name: 'Bert' }} />);
    expect(screen.getByText('Bert')).toBeInTheDocument();
    fireEvent.change(suche(), { target: { value: 'Anna' } });
    await waitFor(() => expect(screen.queryByText('Bert')).toBeNull());
    expect(hinweis()).toBeNull();
  });

  it('der Hinweis lässt sich schließen; ein neuer Sprung zeigt ihn wieder', async () => {
    const { rerender } = renderMitProviders(<Sicht />);
    fireEvent.change(suche(), { target: { value: 'Anna' } });
    await waitFor(() => expect(screen.queryByText('Bert')).toBeNull());
    rerender(<Sicht ziel={{ schluessel: 2, name: 'Bert' }} />);
    await screen.findByText('Bert ist vom Filter verborgen');
    await userEvent.click(screen.getByRole('button', { name: 'Hinweis schließen' }));
    await waitFor(() => expect(hinweis()).toBeNull());
    expect(suche()).toHaveValue('Anna');
    rerender(<Sicht ziel={{ schluessel: 2, name: 'Bert' }} />);
    expect(await screen.findByText('Bert ist vom Filter verborgen')).toBeInTheDocument();
  });
});
