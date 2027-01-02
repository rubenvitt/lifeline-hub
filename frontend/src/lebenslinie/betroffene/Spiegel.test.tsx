import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it } from 'vitest';
import { einsatzKeys } from '../../api/queryKeys';
import type { SpiegelAntragAnzeige } from '../../api/types';
import { change, gruppen, renderSeite, stand } from './betroffeneUmgebung';
import {
  blick,
  feld,
  geladene,
  inBlick,
  openBlick,
  quittung,
  resetBlick,
  sichten,
  taste,
  tippe,
  waehle,
} from './blickUmgebung';

// Eine andere Instanz führt den Einsatz: Was hinausgeht, ist ein Antrag an sie.
const GRUND = 'Spiegel von Kreisverband Nord';

beforeEach(async () => {
  localStorage.clear();
  await resetBlick();
  stand.einsatz = {
    ...stand.einsatz,
    spiegel: {
      antraege_abgelehnt: 0,
      antraege_ausstehend: 0,
      beendet: false,
      bruchstelle: 0,
      gegenstelle: 'Kreisverband Nord',
    },
  };
});

it('Sichten, Verbleib und Notiz werden beantragt, und die Liste bleibt, wie sie ist', async () => {
  renderSeite();
  await openBlick(/R-001/);
  await waehle('SK I, akut');
  await waitFor(() => expect(sichten()).toHaveAccessibleName('R-001 auf SK I beantragen'));
  await userEvent.click(sichten());
  await quittung('R-001 auf SK I beantragt');
  expect(gruppen()).toContain('Nicht gesichtet 1: person-101');

  await userEvent.type(feld('Notiz'), 'wartet am Tor');
  await tippe('Notiz beantragen');
  await quittung('Notiz zu R-001 beantragt');

  await tippe(/^Verbleib erfassen/);
  expect(taste('Verbleib beantragen')).toHaveAttribute('aria-disabled', 'true');
  await waehle('verbleibt vor Ort');
  await tippe(/beantragen$/);
  await quittung(/^R-001.* beantragt$/);

  expect(stand.schritte.map((s) => s.trim())).toEqual([
    'sichte 101 sk1',
    'notiz 101 wartet am Tor',
    'verbleib 101 vor_ort',
  ]);
  expect(geladene()).toEqual([]);
});

it('ein offener Antrag steht an der Zeile und im Kopf, nie in den Zahlen', async () => {
  renderSeite();
  await openBlick(/R-001/);
  const antrag: SpiegelAntragAnzeige = {
    id: 1,
    art: 'sichtung',
    daten: { kategorie: 'sk1' } as never,
    ziel: { pid: 101 } as never,
    zustand: 'ausstehend',
    erfasst_at: '2027-01-01 18:30:00',
  };
  // Im Rahmen hält sie das Hinweisband im Speicher, hier niemand.
  stand.client.setQueryDefaults(einsatzKeys.antraege(7), { gcTime: Infinity });
  act(() => void stand.client.setQueryData(einsatzKeys.antraege(7), [antrag]));
  await waitFor(() => expect(blick()).toHaveTextContent('SK I beantragt'));
  expect(document.getElementById('person-101')).toHaveTextContent('SK I beantragt');
  expect(gruppen()).toContain('Nicht gesichtet 1: person-101');
});

it('was sich nicht beantragen lässt, ist gesperrt und nennt, wer führt', async () => {
  change(101, () => ({ aktuelle_uhs_id: 3 }));
  renderSeite();
  await openBlick(/R-001/);
  await waitFor(() => expect(taste(/^Verlegen/)).toHaveAccessibleDescription(GRUND));
  expect(taste(/^Austragen/)).toHaveAccessibleDescription(GRUND);
  await waehle('tot');
  expect(inBlick().getByRole('checkbox')).toHaveAccessibleDescription(GRUND);
});
