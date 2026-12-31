import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Einheit, Einsatzabschnitt, NeueMeldung } from '../api/types';
import MeldungFormular from './MeldungFormular';
import { TEST_VORSCHLAEGE } from '../test/fuehrungsfunktionen';
import { renderMitProviders } from '../test/utils';
import { toFormWerte } from './toFormWerte';

const SOFORT_OHNE_PFLICHT: NeueMeldung = {
  einheit_id: 3,
  absender: 'Florian 1',
  empfaenger: 'Lage',
  empfaenger_funktion: 's2',
  meldeweg: 'telefon',
  inhalt: 'Deich hält',
  meldungsart: 'sofortmeldung',
  prioritaet: 'sofort',
  richtung: 'extern',
  ereigniszeit: '2026-01-01 09:15:00',
  // Abgewählt: Das Formular schaltet sie bei „Sofort“ sonst ein.
  bestaetigung_pflicht: false,
};
const FAELLE: [string, NeueMeldung][] = [
  ['eine Sofortmeldung, deren Bestätigung abgewählt war', SOFORT_OHNE_PFLICHT],
  [
    'eine mit Frist, ohne Empfänger',
    {
      ...SOFORT_OHNE_PFLICHT,
      einheit_id: undefined,
      abschnitt_id: 5,
      empfaenger: undefined,
      empfaenger_funktion: undefined,
      meldungsart: 'anfrage',
      prioritaet: 'dringend',
      bestaetigung_pflicht: true,
      bestaetigung_frist_min: 7,
    },
  ],
  [
    'eine Lagemeldung an niemand Bestimmten, mit Ort und Punkt',
    {
      ...SOFORT_OHNE_PFLICHT,
      empfaenger_funktion: undefined,
      meldungsart: 'lagemeldung',
      prioritaet: 'normal',
      lage_ort: 'Deich Nord',
      lat: 53.5,
      lon: 10,
    },
  ],
];

describe('Eine abgelehnte Meldung im neuen Formular', () => {
  it.each(FAELLE)('geht unverändert noch einmal hinaus: %s', async (_, daten) => {
    const onAnlegen = vi.fn<(d: NeueMeldung) => Promise<unknown>>().mockResolvedValue(undefined);
    renderMitProviders(
      <MeldungFormular
        senden={false}
        onAnlegen={onAnlegen}
        einsatzId={7}
        einheiten={[{ id: 3, name: '83-1' } as Einheit]}
        abschnitte={[{ id: 5, name: 'Nord' } as Einsatzabschnitt]}
        funktionsVorschlaege={TEST_VORSCHLAEGE}
        // Belegt sonst leere Empfänger und Absender vor.
        eigeneStelle={{ von: 'Florian 1', an: 'ELW' }}
        entwurf={toFormWerte(daten)}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Inhalt / Wortlaut' })).toHaveValue('Deich hält'),
    );
    await userEvent.click(screen.getByRole('button', { name: 'Erfassen' }));
    await waitFor(() => expect(onAnlegen).toHaveBeenCalledTimes(1));
    expect(onAnlegen.mock.calls[0][0]).toEqual(daten);
    // Danach beginnt es leer und nicht wieder mit ihr.
    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: 'Inhalt / Wortlaut' })).toHaveValue(''),
    );
  });
});
