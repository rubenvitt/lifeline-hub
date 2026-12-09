import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { CommandPaletteProvider } from '../command-palette/CommandPaletteProvider';
import { renderMitProviders } from '../test/utils';
import { setzeViewportBreite } from '../test/viewport';
import Datensicht, { spaltenFuer, type Kartenplan } from './Datensicht';

/**
 * Einschränkung der Seite (`vorfilter`, LLH-2547): die Frage der Fragezeile filtert die Ansicht
 * „Personen“. Sie schneidet wie ein Spaltenfilter, steht im Filterhinweis, und „Filter
 * zurücksetzen“ hebt sie mit auf (`frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“).
 */

interface Person {
  id: number;
  name: string;
  frei: boolean;
}

const personen: Person[] = [
  { id: 1, name: 'Anna', frei: true },
  { id: 2, name: 'Bert', frei: false },
  { id: 3, name: 'Cora', frei: true },
];

const spalten = spaltenFuer<Person>()([
  { key: 'name', title: 'Name', dataIndex: 'name', immerSichtbar: true },
]);
type SpaltenKey = (typeof spalten)[number]['key'];
const karte: Kartenplan<Person, SpaltenKey> = { art: 'plan', titel: { spalte: 'name' } };

function Sicht({ onAufheben }: { onAufheben?: () => void }) {
  const [aktiv, setAktiv] = useState(true);
  return (
    <CommandPaletteProvider>
      <Datensicht<Person, SpaltenKey>
        bezeichnung="Personen"
        spalten={spalten}
        daten={personen}
        zeilenSchluessel="id"
        karte={karte}
        form="tabelle"
        suche={{ platzhalter: 'Name' }}
        mehrzahl="Personen"
        leerText="Noch niemand da"
        vorfilter={
          aktiv
            ? {
                merkmal: 'Wer ist frei',
                trifft: (p) => p.frei,
                onAufheben: () => {
                  onAufheben?.();
                  setAktiv(false);
                },
              }
            : null
        }
      />
    </CommandPaletteProvider>
  );
}

describe('Datensicht-Vorfilter (LLH-2547)', () => {
  beforeEach(() => setzeViewportBreite(1440));

  it('schneidet die Zeilen und nennt die Einschränkung mit Zahl im Filterhinweis', async () => {
    renderMitProviders(<Sicht />);
    expect(await screen.findByText('Anna')).toBeInTheDocument();
    expect(screen.getByText('Cora')).toBeInTheDocument();
    expect(screen.queryByText('Bert')).toBeNull();
    const band = document.querySelector('[data-lfh="filterhinweis"]');
    expect(band).not.toBeNull();
    expect(band).toHaveTextContent('2 von 3 Personen');
    expect(band).toHaveTextContent('Wer ist frei');
  });

  it('„Filter zurücksetzen“ hebt die Einschränkung der Seite mit auf', async () => {
    const onAufheben = vi.fn();
    renderMitProviders(<Sicht onAufheben={onAufheben} />);
    const band = (await screen.findByText(/Wer ist frei/)).closest(
      '[data-lfh="filterhinweis"]',
    ) as HTMLElement;
    await userEvent.click(within(band).getByRole('button', { name: 'Filter zurücksetzen' }));
    expect(onAufheben).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Bert')).toBeInTheDocument();
    expect(document.querySelector('[data-lfh="filterhinweis"]')).toBeNull();
  });

  it('wirkt mit der Suche zusammen; leer heißt „Keine Treffer“, nicht der Leertext', async () => {
    renderMitProviders(<Sicht />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Suche in Personen' }), 'Bert');
    expect(await screen.findByText('Keine Treffer für die gewählten Filter')).toBeInTheDocument();
    expect(screen.queryByText('Noch niemand da')).toBeNull();
  });
});
