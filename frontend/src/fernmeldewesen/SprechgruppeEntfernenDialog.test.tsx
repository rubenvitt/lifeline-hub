import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '../api/client';
import { abschnitt, daten, einheit, fs, quellen, sg } from '../test/fernmeldenetz';
import { renderMitProviders } from '../test/utils';
import { baueFernmeldenetz, type Fernmeldenetz } from './fernmeldeskizze';
import type { SkizzenAktionen } from './skizzenAktionen';
import SprechgruppeEntfernenDialog from './SprechgruppeEntfernenDialog';
import type { TeilnehmerAngabe } from './sprechgruppenplan';

/**
 * Dialog „Sprechgruppe entfernen“ (LLH-2413). Was Lage, Sperre und Folge ausmacht, belegt
 * `sprechgruppeEntfernen.test.ts`; hier zählt, was die Person sieht und was der Dialog sendet.
 */

const DMO505 = sg(5, 'DMO', '505', true);
const LEER = sg(9, 'DMO', '999', true);
const ALLE_RECHTE = {
  einsatzabschnitte: true,
  einheiten: true,
  verwaltung: true,
  fernmeldewesen: true,
};
const VOLLSTAENDIG: TeilnehmerAngabe = { art: 'vollstaendig', teilnehmer: [] };

function netz(rechte = ALLE_RECHTE): Fernmeldenetz {
  return baueFernmeldenetz(
    quellen({
      sprechgruppen: daten([DMO505, LEER]),
      fuehrungsstelle: fs(),
      abschnitte: daten([abschnitt(1, { name: 'Abschnitt Nord', sprechgruppen: [DMO505] })]),
      einheiten: daten([einheit(10, { name: '2. Zug', sprechgruppen: [DMO505] })]),
      rechte,
    }),
  );
}

function zeige(
  sprechgruppeId: number,
  o: {
    angabe?: TeilnehmerAngabe;
    entferne?: SkizzenAktionen['entferneSprechgruppe'];
    loese?: SkizzenAktionen['loese'];
    netz?: Fernmeldenetz;
    ohneWeg?: string;
  } = {},
) {
  const loese = vi.fn<SkizzenAktionen['loese']>(o.loese ?? (() => Promise.resolve()));
  const entferne = vi.fn<SkizzenAktionen['entferneSprechgruppe']>(
    o.entferne ?? (() => Promise.resolve()),
  );
  const onSchliessen = vi.fn();
  renderMitProviders(
    <SprechgruppeEntfernenDialog
      einsatzId={7}
      netz={o.netz ?? netz()}
      sprechgruppeId={sprechgruppeId}
      angabe={o.angabe ?? VOLLSTAENDIG}
      aktionen={
        o.ohneWeg ? null : ({ loese, entferneSprechgruppe: entferne } as unknown as SkizzenAktionen)
      }
      gesperrtGrund={o.ohneWeg ?? null}
      onSchliessen={onSchliessen}
    />,
  );
  return { loese, entferne, onSchliessen };
}

describe('SprechgruppeEntfernenDialog', () => {
  it('ohne Teilnehmer: „Entfernen“ und der Satz zum Einsatz', async () => {
    const { entferne, onSchliessen } = zeige(9);
    const dialog = await screen.findByRole('dialog', { name: 'DMO 999 entfernen?' });
    expect(
      within(dialog).getByText('Die Sprechgruppe wird aus dem Einsatz entfernt.'),
    ).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Entfernen' }));
    await waitFor(() => expect(onSchliessen).toHaveBeenCalledTimes(1));
    expect(entferne).toHaveBeenCalledWith(9);
  });

  it('mit Teilnehmern: „Lösen und entfernen“, Namen als Links, löst dann entfernt', async () => {
    const { loese, entferne, onSchliessen } = zeige(5);
    const dialog = await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    expect(dialog).toHaveTextContent(
      'DMO 505 ist 2 Stellen zugeordnet: Abschnitt Nord, 2. Zug. Die Zuordnungen werden gelöst.',
    );
    expect(within(dialog).getByRole('link', { name: 'Abschnitt Nord' })).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lösen und entfernen' }));
    await waitFor(() => expect(onSchliessen).toHaveBeenCalledTimes(1));
    expect(loese.mock.calls).toEqual([
      ['ab-1', 5],
      ['eh-10', 5],
    ]);
    expect(entferne).toHaveBeenCalledWith(5);
  });

  it('gesperrt: Knopf disabled, Grund sichtbar, kein Aufruf', async () => {
    const { loese, entferne } = zeige(5, {
      angabe: {
        art: 'unvollstaendig',
        teilnehmer: [],
        fehlend: [{ quelle: 'einheiten', name: 'Einheiten', zustand: 'gesperrt' }],
      },
    });
    const dialog = await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    expect(within(dialog).getByText(/Teilnehmer nicht vollständig bekannt:/)).toBeInTheDocument();
    const knopf = within(dialog).getByRole('button', { name: 'Lösen und entfernen' });
    expect(knopf).toBeDisabled();
    await userEvent.click(knopf);
    expect(loese).not.toHaveBeenCalled();
    expect(entferne).not.toHaveBeenCalled();
  });

  it('ohne Recht an einer Stelle: gesperrt mit „Einheiten: kein Schreibrecht“, kein Aufruf', async () => {
    const { loese, entferne } = zeige(5, {
      netz: netz({ ...ALLE_RECHTE, einheiten: false }),
    });
    const dialog = await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    expect(within(dialog).getByText('2. Zug: Einheiten: kein Schreibrecht')).toBeInTheDocument();
    const knopf = within(dialog).getByRole('button', { name: 'Lösen und entfernen' });
    expect(knopf).toBeDisabled();
    await userEvent.click(knopf);
    expect(loese).not.toHaveBeenCalled();
    expect(entferne).not.toHaveBeenCalled();
  });

  it('ohne Schreibweg steht nur dessen Grund da, kein Recht an einer Stelle', async () => {
    zeige(5, {
      netz: netz({ ...ALLE_RECHTE, einheiten: false }),
      ohneWeg: 'Ohne Verbindung nicht änderbar',
    });
    const dialog = await screen.findByRole('dialog', { name: 'DMO 505 entfernen?' });
    expect(within(dialog).getByText('Ohne Verbindung nicht änderbar')).toBeInTheDocument();
    expect(within(dialog).queryByText(/kein Schreibrecht/)).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Lösen und entfernen' })).toBeDisabled();
  });

  it('bei 409 im letzten Schritt bleibt der Dialog offen und zeigt den Servertext', async () => {
    const text = 'Die Sprechgruppe ist noch Stellen zugeordnet. Erst die Zuordnungen lösen.';
    const { onSchliessen } = zeige(5, {
      entferne: () => Promise.reject(new ApiError(409, text)),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Lösen und entfernen' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(onSchliessen).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'DMO 505 entfernen?' })).toBeInTheDocument();
  });
});
