import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { modulRecht } from '../../einsatz/rechte';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { setzeOnline } from '../../test/utils';
import { change, renderSeite, stand } from './betroffeneUmgebung';
import {
  blick,
  geladene,
  inBlick,
  openBlick,
  quittung,
  reload,
  resetBlick,
  taste,
  tippe,
  waehle,
} from './blickUmgebung';
import { person } from './personFixture';

beforeEach(() => {
  localStorage.clear();
  return resetBlick();
});
afterEach(() => setzeOnline(true));

const IN_NORD = { aktuelle_uhs_id: 3, aktueller_platz_id: 31 };
const openAufnahme = async () => {
  await openBlick(/R-001/);
  await userEvent.click(await inBlick().findByRole('button', { name: 'In Hilfsstelle aufnehmen' }));
};
/** Die Taste steht erst bereit, wenn Rechte und Freigaben da sind. */
const bereit = (name: string) =>
  waitFor(() => expect(taste(name)).not.toHaveAttribute('aria-disabled'));

describe('Aufnehmen', () => {
  it('Stelle wählen, der Wartebereich steht schon da, dann die Taste', async () => {
    renderSeite();
    await openAufnahme();
    expect(taste(/^R-001 aufnehmen/)).toHaveAccessibleDescription('Hilfsstelle wählen');
    await userEvent.click(await inBlick().findByRole('radio', { name: 'UHS Nord' }));
    await waitFor(() => expect(inBlick().getByRole('radio', { name: 'Bett 1' })).toBeVisible());
    expect(inBlick().getByRole('radio', { name: 'Wartebereich (ohne Platz)' })).toBeChecked();
    expect(inBlick().getByRole('radio', { name: 'Bett 2' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await waehle('Bett 1');
    expect(inBlick().getByText('Kommt ins Tagebuch.')).toBeVisible();
    await tippe('R-001 in UHS Nord aufnehmen');
    await quittung('R-001 in UHS Nord aufgenommen');
    expect(stand.schritte).toEqual(['belegung 101 eintritt 3 31']);
    expect(blick()).toHaveTextContent('VerbleibUHS Nord');
    expect(geladene()).toEqual([]);
  });

  it('eine geplante aktiviert sie erst; scheitert danach die Aufnahme, sagt sie es', async () => {
    stand.ablehnung.belegung = [409, 'Platz ist belegt'];
    renderSeite();
    await openAufnahme();
    await userEvent.click(await inBlick().findByRole('radio', { name: 'UHS Süd' }));
    // Auch wenn die Liste danach nicht neu kommt, ist sie schon aktiv.
    server.use(http.get('/api/incidents/7/uhs', () => HttpResponse.error()));
    await tippe('UHS Süd aktivieren und R-001 aufnehmen');
    expect(await inBlick().findByRole('alert')).toHaveTextContent(
      'UHS Süd ist jetzt aktiv. R-001 nicht aufgenommen: Platz ist belegt',
    );
    stand.ablehnung = {};
    await bereit('R-001 in UHS Süd aufnehmen');
    await tippe('R-001 in UHS Süd aufnehmen');
    await quittung('R-001 in UHS Süd aufgenommen');
    expect(stand.schritte).toEqual([
      'aktiviere 4 aktiv',
      'belegung 101 eintritt 4',
      'belegung 101 eintritt 4',
    ]);
  });

  it('wer schon drin ist, wird verlegt, und der Platz von jetzt zählt nicht', async () => {
    stand.personen = [person(1, IN_NORD)];
    renderSeite();
    await openBlick(/R-001/);
    await bereit('Verlegen');
    await tippe('Verlegen');
    await userEvent.click(await inBlick().findByRole('radio', { name: 'UHS Nord' }));
    await tippe('R-001 in UHS Nord verlegen');
    await quittung('R-001 in UHS Nord verlegt');
    expect(stand.schritte).toEqual(['belegung 101 wechsel 3']);
  });

  it('ohne geladene Plätze bleibt der Wartebereich, und es steht da', async () => {
    stand.plaetze = null;
    renderSeite();
    await openAufnahme();
    await userEvent.click(await inBlick().findByRole('radio', { name: 'UHS Nord' }));
    expect(
      await inBlick().findByText('Plätze nicht geladen: nur der Wartebereich ist wählbar.'),
    ).toBeVisible();
  });

  it('braucht beide Rechte und sagt, welches fehlt', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: rechteFuer('einsatzleitung').filter(
        (r) => r !== modulRecht('unfallhilfsstellen', 'write'),
      ),
    };
    renderSeite();
    await openBlick(/R-001/);
    await waitFor(() =>
      expect(taste('In Hilfsstelle aufnehmen')).toHaveAccessibleDescription(
        /Unfallhilfsstellen|Hilfsstellen/,
      ),
    );
    expect(taste(/^Verbleib erfassen/)).not.toHaveAttribute('aria-disabled');
  });

  it('ohne Netz ist sie gesperrt', async () => {
    renderSeite();
    await openBlick(/R-001/);
    act(() => setzeOnline(false));
    await waitFor(() =>
      expect(taste('In Hilfsstelle aufnehmen')).toHaveAccessibleDescription(
        'Ohne Verbindung nicht änderbar',
      ),
    );
  });
});

describe('Austragen', () => {
  const austragen = async () => {
    stand.personen = [person(1, IN_NORD)];
    renderSeite();
    await openBlick(/R-001/);
    await bereit('Austragen');
    await tippe('Austragen');
    // In der Quittung und am Eintrag, wo der Rückweg stehen bleibt.
    await waitFor(() =>
      expect(screen.getAllByText('R-001 aus UHS Nord ausgetragen')).toHaveLength(2),
    );
  };
  const zurueck = () => screen.getAllByRole('button', { name: 'Zurücknehmen' });

  it('zwei Griffe, und es lässt sich zurücknehmen', async () => {
    await austragen();
    expect(stand.schritte).toEqual(['belegung 101 austritt']);
    await userEvent.click(zurueck()[0]);
    await quittung('Zurückgenommen: R-001 aus UHS Nord ausgetragen');
    expect(stand.schritte[1]).toBe('zurueck 101 77');
    expect(stand.personen[0]).toMatchObject(IN_NORD);
    expect(geladene()).toEqual([]);
  });

  it('ist der Platz weg, steht das am Eintrag', async () => {
    await austragen();
    stand.isPlatzWeg = true;
    await userEvent.click(zurueck()[0]);
    await waitFor(() =>
      expect(blick()).toHaveTextContent(
        'R-001 wieder in UHS Nord, im Wartebereich: der Platz ist nicht frei',
      ),
    );
  });

  it('nimmt jemand anders sie wieder auf, geht der Rückweg', async () => {
    await austragen();
    await reload();
    change(101, () => ({ aktuelle_uhs_id: 4 }));
    await reload();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Zurücknehmen' })).toBeNull());
  });

  it('eine Notiz danach nimmt den Rückweg nicht weg', async () => {
    await austragen();
    await userEvent.type(inBlick().getByRole('textbox', { name: 'Notiz' }), 'abgeholt');
    await tippe('Notiz eintragen');
    await quittung('Notiz zu R-001 eingetragen');
    expect(taste('Zurücknehmen')).toBeVisible();
  });

  it('abgelehnt steht der Grund da', async () => {
    stand.ablehnung.belegung = [409, 'Die Person ist in keiner Hilfsstelle'];
    stand.personen = [person(1, IN_NORD)];
    renderSeite();
    await openBlick(/R-001/);
    await bereit('Austragen');
    await tippe('Austragen');
    expect(await inBlick().findByRole('alert')).toHaveTextContent(/R-001 nicht ausgetragen/);
  });
});
