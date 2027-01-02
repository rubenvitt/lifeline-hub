import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rechteFuer } from '../../test/rechte';
import { armRiegel } from '../../test/riegel';
import { queueLeerenFuerTests } from '../../offline/queue';
import { setzeOnline } from '../../test/utils';
import { change, gruppen, renderSeite, stand } from './betroffeneUmgebung';
import {
  blick,
  einzelne,
  flaeche,
  inBlick,
  openBlick,
  quittung,
  reload,
  resetBlick,
  sichten,
  waehle,
} from './blickUmgebung';
import { gesichtet, kuerzeFuerPlatte } from './personFixture';

beforeEach(() => {
  localStorage.clear();
  return resetBlick();
});
afterEach(() => {
  setzeOnline(true);
  vi.restoreAllMocks();
});

describe('Sichten', () => {
  it('zwei Griffe: Fläche, dann die Taste mit Nummer und Kategorie', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    expect(sichten()).toHaveAccessibleName('R-001 auf SK I sichten');
    expect(
      inBlick().getByText('Kommt ins Tagebuch. Zurück geht es nur mit einer neuen Sichtung.'),
    ).toBeVisible();
    await userEvent.click(sichten());
    await quittung('R-001 auf SK I gesichtet');
    expect(stand.schritte).toEqual(['sichte 101 sk1']);
    expect(flaeche('SK I, akut')).not.toBeChecked();
    await waitFor(() => expect(gruppen()).toContain('SK I, akut 1: person-101'));
    expect(screen.queryByRole('button', { name: /zurücknehmen/i })).toBeNull();
    expect(einzelne()).toEqual(['POST /persons/101/triage']);
  });

  it('lässt sich vor dem Senden umwählen, die Taste sagt immer, was gilt', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    await waehle('SK III, leicht');
    expect(flaeche('SK I, akut')).not.toBeChecked();
    expect(sichten()).toHaveAccessibleName('R-001 auf SK III sichten');
    expect(stand.schritte).toEqual([]);
  });

  it('ein Doppeltipp auf die Taste sichtet einmal', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    armRiegel();
    await userEvent.dblClick(sichten());
    await quittung('R-001 auf SK I gesichtet');
    expect(stand.schritte).toEqual(['sichte 101 sk1']);
  });

  it('solange es läuft, nimmt nichts etwas an', async () => {
    let frei = () => {};
    stand.halt = new Promise((fertig) => (frei = fertig));
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    await userEvent.click(sichten());
    await waehle('SK II, schwer');
    expect(flaeche('SK I, akut')).toBeChecked();
    expect(sichten()).toHaveAttribute('aria-disabled', 'true');
    act(() => frei());
    await quittung('R-001 auf SK I gesichtet');
    expect(stand.schritte).toHaveLength(1);
  });

  it('die Begründung geht mit und ist danach weg', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await userEvent.type(inBlick().getByRole('textbox', { name: /Kurzbegründung/ }), 'Atemnot');
    await waehle('SK I, akut');
    await userEvent.click(sichten());
    await quittung('R-001 auf SK I gesichtet');
    expect(stand.schritte).toEqual(['sichte 101 sk1 Atemnot']);
    expect(inBlick().getByRole('textbox', { name: /Kurzbegründung/ })).toHaveValue('');
  });
});

describe('„tot“', () => {
  const HAEKCHEN = 'Status auch auf verstorben setzen';
  const haekchen = () => inBlick().getByRole('checkbox', { name: HAEKCHEN });
  const waehleTot = async () => {
    await openBlick(/R-001/);
    expect(inBlick().queryByRole('checkbox')).toBeNull();
    await waehle('tot');
    expect(haekchen()).not.toBeChecked();
  };

  it('ohne Häkchen bleibt der Status', async () => {
    renderSeite();
    await waehleTot();
    await userEvent.click(sichten());
    await quittung('R-001 auf tot gesichtet');
    expect(stand.schritte).toEqual(['sichte 101 tot']);
  });

  it('mit Häkchen folgt der Status als zweiter Aufruf', async () => {
    renderSeite();
    await waehleTot();
    await userEvent.click(haekchen());
    await userEvent.click(sichten());
    await quittung('R-001 auf tot gesichtet, Status verstorben');
    expect(stand.schritte).toEqual(['sichte 101 tot', 'status 101 verstorben']);
  });

  it('das Häkchen gilt nur für „tot“', async () => {
    renderSeite();
    await waehleTot();
    await userEvent.click(haekchen());
    await waehle('SK I, akut');
    await waehle('tot');
    expect(haekchen()).not.toBeChecked();
  });

  it('scheitert der Status, steht beides da, und er lässt sich allein nachholen', async () => {
    stand.ablehnung.status = [409, 'Status wurde inzwischen geändert'];
    renderSeite();
    await waehleTot();
    await userEvent.click(haekchen());
    await userEvent.click(sichten());
    const grund = await inBlick().findByRole('alert');
    expect(grund).toHaveTextContent(
      'R-001 auf tot gesichtet. Status nicht auf verstorben gesetzt: Status wurde inzwischen geändert',
    );
    stand.ablehnung = {};
    await userEvent.click(inBlick().getByRole('button', { name: 'R-001 auf verstorben setzen' }));
    await quittung('R-001: Status verstorben');
    expect(stand.schritte).toEqual([
      'sichte 101 tot',
      'status 101 verstorben',
      'status 101 verstorben',
    ]);
    expect(inBlick().queryByRole('alert')).toBeNull();
  });

  it.each([
    ['einer Hilfsstelle', { aktuelle_uhs_id: 3 }, 'Trägt auch aus UHS Nord aus.'],
    [
      'einer Betreuungsstelle',
      { aktuelle_verbleib_art: 'notunterkunft', aktuelle_verbleib_betreuungsstelle_id: 6 },
      'Trägt auch aus der Betreuungsstelle aus.',
    ],
    [
      'beiden',
      {
        aktuelle_uhs_id: 3,
        aktuelle_verbleib_art: 'notunterkunft',
        aktuelle_verbleib_betreuungsstelle_id: 6,
      },
      'Trägt auch aus UHS Nord und der Betreuungsstelle aus.',
    ],
  ] as const)('liegt sie in %s, sagt das Häkchen, was es beendet', async (_, wo, satz) => {
    change(101, () => wo);
    renderSeite();
    await waehleTot();
    expect(blick()).not.toHaveTextContent('Trägt auch');
    expect(blick()).toHaveTextContent('Zurück geht es nur mit einer neuen Sichtung.');
    await userEvent.click(haekchen());
    await waitFor(() => expect(blick()).toHaveTextContent(satz));
    expect(blick()).toHaveTextContent(
      'Zurück geht es nur mit einer neuen Sichtung, beim Status nur in der Akte.',
    );
  });

  it('fehlt nur noch der Status, steht an seiner Taste dasselbe', async () => {
    change(101, () => ({ aktuelle_uhs_id: 3 }));
    stand.ablehnung.status = [409, 'Nein'];
    renderSeite();
    await waehleTot();
    await userEvent.click(haekchen());
    await userEvent.click(sichten());
    await inBlick().findByRole('button', { name: 'R-001 auf verstorben setzen' });
    expect(blick()).toHaveTextContent(
      'Kommt ins Tagebuch. Trägt auch aus UHS Nord aus. Zurück geht der Status nur in der Akte.',
    );
  });

  it('scheitert schon die Sichtung, geht der Status nicht hinaus', async () => {
    stand.ablehnung.sichte = [409, 'Nein'];
    renderSeite();
    await waehleTot();
    await userEvent.click(haekchen());
    await userEvent.click(sichten());
    await inBlick().findByRole('alert');
    expect(stand.schritte).toEqual(['sichte 101 tot']);
    expect(haekchen()).toBeChecked();
  });

  it('ohne Netz ist das Häkchen gesperrt', async () => {
    renderSeite();
    await openBlick(/R-001/);
    act(() => setzeOnline(false));
    await waehle('tot');
    expect(haekchen()).toHaveAttribute('aria-disabled', 'true');
    expect(haekchen()).toHaveAccessibleDescription(/Ohne Verbindung/);
  });
});

describe('Inzwischen und abgelehnt', () => {
  it('nennt eine fremde Sichtung über der Wahl, die bleibt', async () => {
    renderSeite();
    await openBlick(/R-002/);
    await waehle('SK I, akut');
    change(102, () => gesichtet('sk2', '18:20'));
    await reload();
    expect(await inBlick().findByText(/^inzwischen SK II, /)).toBeVisible();
    expect(flaeche('SK I, akut')).toBeChecked();
    expect(sichten()).not.toHaveAttribute('aria-disabled');
  });

  it('die eigene Sichtung ist keine fremde', async () => {
    renderSeite();
    await openBlick(/R-002/);
    await waehle('SK I, akut');
    await userEvent.click(sichten());
    await quittung('R-002 auf SK I gesichtet');
    await reload();
    expect(inBlick().queryByText(/inzwischen/)).toBeNull();
  });

  it.each([
    [422, 'Person ist nicht anwesend (Status abgemeldet)'],
    [409, 'Stornierte Person kann nicht gesichtet werden'],
  ] as const)(
    '%i: Wahl und Text bleiben, die Taste ist gesperrt, nichts lädt',
    async (code, text) => {
      stand.ablehnung.sichte = [code, text];
      renderSeite();
      await openBlick(/R-001/);
      await userEvent.type(inBlick().getByRole('textbox', { name: /Kurzbegründung/ }), 'Atemnot');
      await waehle('SK I, akut');
      await userEvent.click(sichten());
      expect(await inBlick().findByRole('alert')).toHaveTextContent(
        `R-001 nicht gesichtet: ${text}`,
      );
      expect(flaeche('SK I, akut')).toBeChecked();
      expect(inBlick().getByRole('textbox', { name: /Kurzbegründung/ })).toHaveValue('Atemnot');
      expect(sichten()).toHaveAttribute('aria-disabled', 'true');
      expect(sichten()).toHaveAccessibleDescription('nicht angenommen');
      expect(einzelne()).toEqual(['POST /persons/101/triage']);
      // Eine andere Wahl ist ein neuer Versuch.
      await waehle('SK II, schwer');
      expect(sichten()).not.toHaveAttribute('aria-disabled');
    },
  );

  it('wird sie währenddessen abgemeldet, bleibt die Wahl stehen, und die Taste nennt den Grund', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    change(101, () => ({ status: 'abgemeldet' }));
    await reload();
    await waitFor(() => expect(sichten()).toHaveAccessibleDescription(/^R-001 ist abgemeldet/));
    expect(flaeche('SK I, akut')).toBeChecked();
  });

  it('verschwindet sie aus der Liste, bleibt der Seitenblick mit ihrem letzten Stand', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    stand.personen = stand.personen.filter((p) => p.id !== 101);
    await reload();
    await waitFor(() =>
      expect(sichten()).toHaveAccessibleDescription('R-001 steht nicht mehr in der Liste'),
    );
    expect(flaeche('SK I, akut')).toBeChecked();
    expect(screen.queryByText(/aus dem Link/)).toBeNull();
    expect(einzelne()).toEqual([]);
  });

  it('vermisst: keine Flächen, aber der Grund', async () => {
    change(101, () => ({ status: 'vermisst' }));
    renderSeite();
    await openBlick(/R-001/);
    expect(inBlick().queryByRole('radio')).toBeNull();
    expect(inBlick().getByText('R-001 ist vermisst, gesichtet wird nur, wer da ist')).toBeVisible();
    expect(inBlick().getByRole('button', { name: 'Akte öffnen' })).toBeVisible();
  });

  it('ohne Schreibrecht: keine Flächen, aber der Grund', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rolle: 'beobachter',
      meine_rechte: rechteFuer('beobachter'),
    } as typeof stand.einsatz;
    renderSeite();
    await openBlick(/R-001/);
    await waitFor(() => expect(inBlick().queryByRole('radio')).toBeNull());
    expect(blick()).toHaveTextContent(/Recht|Schreib/);
  });
});

describe('Ohne Netz', () => {
  it('merkt vor und zeigt es im Seitenblick und an der Zeile, nie in den Zahlen', async () => {
    renderSeite();
    await openBlick(/R-001/);
    act(() => setzeOnline(false));
    await waehle('SK I, akut');
    expect(sichten()).toHaveAccessibleName('R-001 auf SK I vormerken');
    await userEvent.click(sichten());
    await quittung(/^R-001 auf SK I vorgemerkt/);
    await waitFor(() => expect(blick()).toHaveTextContent('SK I vorgemerkt'));
    expect(document.getElementById('person-101')).toHaveTextContent('SK I vorgemerkt');
    expect(gruppen()).toContain('Nicht gesichtet 1: person-101');
    expect(stand.schritte).toEqual([]);
  });

  it('kommt die eigene vorgemerkte beim Server an, ist sie keine fremde', async () => {
    renderSeite();
    await openBlick(/R-001/);
    act(() => setzeOnline(false));
    await waehle('SK I, akut');
    await userEvent.click(sichten());
    await waitFor(() => expect(blick()).toHaveTextContent('SK I vorgemerkt'));
    // Auch nach dem Schließen: Was dieses Gerät vorgemerkt hat, ist nicht fremd.
    await userEvent.click(inBlick().getByRole('button', { name: 'Schließen' }));
    await openBlick(/R-001/);
    await act(() => queueLeerenFuerTests());
    change(101, () => gesichtet('sk1', '18:20'));
    act(() => setzeOnline(true));
    await reload();
    await waitFor(() => expect(gruppen().join()).toContain('Nicht gesichtet 0'));
    expect(inBlick().queryByText(/inzwischen/)).toBeNull();
    // Eine fremde danach schon.
    change(101, () => gesichtet('sk3', '18:25'));
    await reload();
    expect(await inBlick().findByText(/^inzwischen SK III, /)).toBeVisible();
  });

  it('von der Platte heißt Fehlendes „nicht geladen“', async () => {
    stand.personen = [kuerzeFuerPlatte(stand.personen[0])];
    renderSeite();
    await openBlick(/R-001/);
    const zeile = inBlick().getByText('Zustand').parentElement!;
    expect(zeile).toHaveTextContent('nicht geladen');
  });
});
