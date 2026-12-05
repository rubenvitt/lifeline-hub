import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../api/client';
import { gewaehlteOptionen, listeVon, oeffne, waehle } from '../test/auswahlListe';
import { abschnitt, daten, einheit, fs, quellen, sg, stelle } from '../test/fernmeldenetz';
import { renderMitProviders } from '../test/utils';
import { baueFernmeldenetz, type Fernmeldenetz } from './fernmeldeskizze';
import type { SkizzenAktionen } from './skizzenAktionen';
import SprechgruppeZuordnenDialog from './SprechgruppeZuordnenDialog';

/**
 * Dialog „Sprechgruppe zuordnen“ (LLH-2432): die Handlung an den Lücken „Einsatzlokale
 * Sprechgruppen ohne Zuordnung“ und „Sprechgruppen mit nur einem Teilnehmer“. Was er anbietet,
 * belegt `sprechgruppeZuordnen.test.ts`; hier zählt, was die Person sieht und was er sendet.
 */

const DMO505 = sg(5, 'DMO', '505');
const LOKAL = sg(9, 'DMO', 'DMO 999', true);
const ALLE_RECHTE = {
  einsatzabschnitte: true,
  einheiten: true,
  verwaltung: true,
  fernmeldewesen: true,
};

function netz(p: Parameters<typeof quellen>[0] = {}): Fernmeldenetz {
  return baueFernmeldenetz(
    quellen({
      sprechgruppen: daten([DMO505, LOKAL]),
      fuehrungsstelle: fs({ rufname: 'Florian 10/1' }),
      abschnitte: daten([
        abschnitt(1, { name: 'EA Nord', sprechgruppen: [DMO505] }),
        abschnitt(2, { name: 'EA Süd' }),
      ]),
      einheiten: daten([
        einheit(10, { name: '1. Zug', funkrufname: 'Florian 1/10', abschnitt_id: 1 }),
      ]),
      stellen: daten([stelle(5, 'leitstelle', { bezeichnung: 'ILS Musterhausen' })]),
      rechte: ALLE_RECHTE,
      ...p,
    }),
  );
}

function zeige(
  sprechgruppeId: number,
  o: { netz?: Fernmeldenetz; ordneZu?: SkizzenAktionen['ordneZu'] } = {},
) {
  const ordneZu = vi.fn<SkizzenAktionen['ordneZu']>(o.ordneZu ?? (() => Promise.resolve()));
  const onSchliessen = vi.fn();
  const aktionen = { ordneZu } as unknown as SkizzenAktionen;
  const dialog = (n: Fernmeldenetz, gesperrtGrund: string | null = null) => (
    <SprechgruppeZuordnenDialog
      einsatzId={7}
      netz={n}
      sprechgruppeId={sprechgruppeId}
      aktionen={gesperrtGrund === null ? aktionen : null}
      gesperrtGrund={gesperrtGrund}
      onSchliessen={onSchliessen}
    />
  );
  const { rerender } = renderMitProviders(dialog(o.netz ?? netz()));
  return {
    ordneZu,
    onSchliessen,
    neuesNetz: (n: Fernmeldenetz) => rerender(dialog(n)),
    /** Der Schreibweg fällt weg (Verbindung, Schreibrecht): die Seite reicht nur noch den Grund. */
    sperre: (grund: string) => rerender(dialog(o.netz ?? netz(), grund)),
  };
}

const zuordnen = () => userEvent.click(screen.getByRole('button', { name: 'Zuordnen' }));

describe('SprechgruppeZuordnenDialog', () => {
  it('nennt die Sprechgruppe im Titel und ihre Teilnehmer mit dem Weg zum Lösen', async () => {
    zeige(5);
    const dialog = await screen.findByRole('dialog', { name: 'DMO 505 zuordnen' });
    expect(within(dialog).getByRole('link', { name: 'EA Nord' })).toHaveAttribute(
      'href',
      '/einsaetze/7/einsatzabschnitte?abschnitt=1&feld=sprechgruppen',
    );
  });

  it('ohne Teilnehmer steht „keine“', async () => {
    zeige(9);
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    expect(within(dialog).getByText('Teilnehmer')).toBeInTheDocument();
    expect(within(dialog).getByText('keine')).toBeInTheDocument();
    expect(within(dialog).queryAllByRole('link')).toHaveLength(0);
  });

  it('bietet die Stellen gruppiert an, mit Rufname; wer die Sprechgruppe trägt, fehlt', async () => {
    zeige(5);
    await oeffne('Stellen');
    const liste = listeVon('Stellen')!;
    expect([...liste.querySelectorAll('.ant-select-item-group')].map((g) => g.textContent)).toEqual(
      ['Führungsstelle', 'Abschnitte', 'Einheiten', 'Externe Stellen'],
    );
    expect(within(liste).queryByText('EA Nord')).toBeNull();
    expect(within(liste).getByText('EA Süd')).toBeInTheDocument();
    expect(within(liste).getByText('Florian 1/10')).toBeInTheDocument();
  });

  it('ohne Wahl sendet „Zuordnen“ nichts und nennt das fehlende Feld', async () => {
    const { ordneZu, onSchliessen } = zeige(9);
    await zuordnen();
    expect(await screen.findByText('Stellen fehlt')).toBeInTheDocument();
    expect(ordneZu).not.toHaveBeenCalled();
    expect(onSchliessen).not.toHaveBeenCalled();
  });

  it('ordnet die gewählten Stellen in der Folge der Auswahl zu und schließt', async () => {
    const { ordneZu, onSchliessen } = zeige(9);
    await waehle('Stellen', '1. Zug', 'EA Süd');
    await zuordnen();
    await waitFor(() => expect(onSchliessen).toHaveBeenCalledTimes(1));
    expect(ordneZu.mock.calls).toEqual([
      ['eh-10', 9],
      ['ab-2', 9],
    ]);
  });

  it('lehnt der Server eine Stelle ab, bleibt der Dialog offen: der Grund steht da, der Rest bleibt gewählt', async () => {
    const ablehnung = vi
      .fn<SkizzenAktionen['ordneZu']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError(403, 'Einheiten: kein Schreibrecht'))
      .mockResolvedValue(undefined);
    const { ordneZu, onSchliessen } = zeige(9, { ordneZu: ablehnung });
    await waehle('Stellen', 'EA Süd', '1. Zug', 'ILS Musterhausen');
    await zuordnen();
    const meldung = await screen.findByRole('alert');
    expect(meldung).toHaveTextContent('Nicht gespeichert');
    expect(onSchliessen).not.toHaveBeenCalled();
    expect(ordneZu).toHaveBeenCalledTimes(2);
    // Angekommenes fällt aus der Auswahl, der Rest bleibt gewählt.
    expect(await gewaehlteOptionen('Stellen')).toEqual(['1. Zug', 'ILS Musterhausen']);
    await zuordnen();
    await waitFor(() => expect(onSchliessen).toHaveBeenCalledTimes(1));
    expect(ordneZu.mock.calls.slice(2)).toEqual([
      ['eh-10', 9],
      ['ks-5', 9],
    ]);
  });

  it('solange zugeordnet wird, ist „Abbrechen“ gesperrt: nichts läuft ohne Dialog weiter', async () => {
    let ankommen!: () => void;
    const { ordneZu, onSchliessen } = zeige(9, {
      ordneZu: () => new Promise<void>((fertig) => (ankommen = fertig)),
    });
    await waehle('Stellen', 'EA Süd', '1. Zug');
    await zuordnen();
    await waitFor(() => expect(ordneZu).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeDisabled();
    expect(onSchliessen).not.toHaveBeenCalled();
    ankommen();
    await waitFor(() => expect(ordneZu).toHaveBeenCalledTimes(2));
    ankommen();
    await waitFor(() => expect(onSchliessen).toHaveBeenCalledTimes(1));
  });

  it('fällt der Schreibweg weg, bleibt der Dialog mit seiner Auswahl stehen und nennt den Grund', async () => {
    const { ordneZu, onSchliessen, sperre } = zeige(9);
    await waehle('Stellen', 'EA Süd');
    sperre('Ohne Verbindung nicht änderbar');
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    expect(within(dialog).getByText('Ohne Verbindung nicht änderbar')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Zuordnen' })).toBeDisabled();
    expect(await gewaehlteOptionen('Stellen')).toEqual(['EA Süd']);
    expect(ordneZu).not.toHaveBeenCalled();
    expect(onSchliessen).not.toHaveBeenCalled();
  });

  it('eine Stelle ohne Schreibrecht ist nicht wählbar und nennt ihren Grund', async () => {
    zeige(9, { netz: netz({ rechte: { ...ALLE_RECHTE, einheiten: false } }) });
    await oeffne('Stellen');
    const option = within(listeVon('Stellen')!)
      .getByText('1. Zug')
      .closest('.ant-select-item-option')!;
    expect(option).toHaveClass('ant-select-item-option-disabled');
    expect(option).toHaveTextContent('Einheiten: kein Schreibrecht');
  });

  it('trägt eine gewählte Stelle die Sprechgruppe inzwischen (Live), fällt sie aus der Auswahl', async () => {
    const { neuesNetz } = zeige(9);
    await waehle('Stellen', 'EA Süd', '1. Zug');
    neuesNetz(
      netz({
        abschnitte: daten([
          abschnitt(1, { name: 'EA Nord', sprechgruppen: [DMO505] }),
          abschnitt(2, { name: 'EA Süd', sprechgruppen: [LOKAL] }),
        ]),
      }),
    );
    expect(await screen.findByRole('link', { name: 'EA Süd' })).toBeInTheDocument();
    expect(await gewaehlteOptionen('Stellen')).toEqual(['1. Zug']);
  });

  it('verschwindet die Sprechgruppe, schließt der Dialog', async () => {
    const { onSchliessen, neuesNetz } = zeige(9);
    await screen.findByRole('dialog', { name: 'DMO 999 zuordnen' });
    neuesNetz(netz({ sprechgruppen: daten([DMO505]) }));
    await waitFor(() => expect(onSchliessen).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
