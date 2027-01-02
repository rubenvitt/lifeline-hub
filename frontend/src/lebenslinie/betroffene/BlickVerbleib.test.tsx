import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { modulRecht } from '../../einsatz/rechte';
import { rechteFuer } from '../../test/rechte';
import { armRiegel } from '../../test/riegel';
import { setzeOnline } from '../../test/utils';
import { ort, renderSeite, stand } from './betroffeneUmgebung';
import {
  blick,
  feld,
  flaeche,
  geladene,
  inBlick,
  openBlick,
  quittung,
  reload,
  resetBlick,
  sichten,
  taste,
  tippe,
  waehle,
} from './blickUmgebung';
import { person } from './personFixture';

beforeEach(() => {
  localStorage.clear();
  return resetBlick();
});
afterEach(() => {
  setzeOnline(true);
  vi.restoreAllMocks();
});

const openVerbleib = async () => {
  await openBlick(/R-001/);
  await tippe(/^Verbleib erfassen/);
};
const textfelder = () =>
  inBlick()
    .queryAllByRole('textbox')
    .filter((f) => !f.closest('details:not([open])'))
    .map((f) => f.getAttribute('aria-label') ?? (f as HTMLInputElement).labels?.[0]?.textContent);

describe('Verbleib', () => {
  it('tritt an die Stelle der Sichtung, mit einem Weg zurück', async () => {
    renderSeite();
    await openBlick(/R-001/);
    await waehle('SK I, akut');
    await tippe(/^Verbleib erfassen/);
    expect(inBlick().queryByRole('radio', { name: 'SK I, akut' })).toBeNull();
    expect(taste(/^Verbleib eintragen/)).toHaveAccessibleDescription('Art wählen');
    await tippe('Zurück zum Sichten');
    expect(flaeche('SK I, akut')).toBeChecked();
    expect(sichten()).toHaveAccessibleName('R-001 auf SK I sichten');
  });

  it('die Art sind Flächen, danach stehen nur ihre Felder da', async () => {
    renderSeite();
    await openVerbleib();
    expect(
      inBlick()
        .getAllByRole('radio')
        .map((r) => r.textContent),
    ).toEqual([
      'Transport',
      'Notunterkunft',
      'Entlassung vor Ort',
      'verbleibt vor Ort',
      'Verbleib des Leichnams',
    ]);
    expect(textfelder()).toEqual([]);
    await waehle('Transport');
    expect(textfelder()).toEqual(['Rettungsmittel', 'Ziel']);
    await waehle('verbleibt vor Ort');
    expect(textfelder()).toEqual(['Ziel']);
    await waehle('Entlassung vor Ort');
    expect(inBlick().getByRole('radiogroup', { name: 'Entlassen an' })).toBeVisible();
  });

  it('ohne Ziel: Art, Taste, und der Satz ins Tagebuch', async () => {
    renderSeite();
    await openVerbleib();
    await waehle('verbleibt vor Ort');
    expect(inBlick().getByText('Kommt ins Tagebuch.')).toBeVisible();
    await tippe('R-001 vor Ort belassen');
    await quittung('R-001 vor Ort belassen');
    expect(stand.verbleibe).toEqual([expect.objectContaining({ art: 'vor_ort', ziel: null })]);
    expect(flaeche('SK I, akut')).toBeVisible();
    expect(geladene()).toEqual([]);
  });

  it('ein Fahrzeug aus dem Einsatz heißt Eigentransport, eingetippt heißt es fremd', async () => {
    renderSeite();
    await openVerbleib();
    await waehle('Transport');
    expect(taste('R-001 auf Transport setzen')).toHaveAccessibleDescription('Rettungsmittel fehlt');
    await userEvent.click(await inBlick().findByRole('button', { name: /^Ahlen 1\/83-1/ }));
    expect(feld('Rettungsmittel')).toHaveValue('Ahlen 1/83-1');
    await userEvent.type(feld('Ziel'), 'Klin');
    await tippe(/^Klinikum Mitte/);
    await tippe('R-001 auf Transport setzen');
    await quittung('R-001 auf Transport gesetzt');
    expect(stand.verbleibe[0]).toMatchObject({
      ziel: 'Klinikum Mitte',
      transportmittel: 'Ahlen 1/83-1',
      transport_durch: 'eigen',
      einsatz_fahrzeug_id: 51,
    });

    await openBlick(/R-002/);
    await tippe(/^Verbleib erfassen/);
    await waehle('Transport');
    await userEvent.click(await inBlick().findByRole('button', { name: /^Ahlen 1\/83-1/ }));
    await userEvent.type(feld('Rettungsmittel'), ' NEF');
    await tippe('R-002 auf Transport setzen');
    await quittung('R-002 auf Transport gesetzt');
    expect(stand.verbleibe[1]).toMatchObject({
      transportmittel: 'Ahlen 1/83-1 NEF',
      transport_durch: 'fremd',
    });
  });

  it('die Stelle der Betreuung belegt das Ziel vor und geht mit', async () => {
    renderSeite();
    await openVerbleib();
    await waehle('Notunterkunft');
    await userEvent.click(await inBlick().findByRole('radio', { name: 'Turnhalle' }));
    expect(feld('Ziel')).toHaveValue('Turnhalle');
    await tippe('R-001 in Notunterkunft melden');
    await quittung('R-001 in Notunterkunft gemeldet');
    expect(stand.verbleibe[0]).toMatchObject({ betreuungsstelle_id: 6, ziel: 'Turnhalle' });
  });

  it('wechselt die Art, geht der Name der Stelle nicht als Transportziel mit', async () => {
    renderSeite();
    await openVerbleib();
    await waehle('Notunterkunft');
    await userEvent.click(await inBlick().findByRole('radio', { name: 'Turnhalle' }));
    await waehle('Transport');
    expect(feld('Ziel')).toHaveValue('');
  });

  it('ein Ziel von Hand löst die Stelle, und es steht da', async () => {
    renderSeite();
    await openVerbleib();
    await waehle('Notunterkunft');
    await userEvent.click(await inBlick().findByRole('radio', { name: 'Turnhalle' }));
    await userEvent.clear(feld('Ziel'));
    await userEvent.type(feld('Ziel'), 'Schule B');
    expect(flaeche('ohne Stelle')).toBeChecked();
    expect(inBlick().getByText('Turnhalle ist nicht mehr gewählt.')).toBeVisible();
    await tippe('R-001 in Notunterkunft melden');
    await quittung('R-001 in Notunterkunft gemeldet');
    expect(stand.verbleibe[0]).toMatchObject({ ziel: 'Schule B' });
    expect(stand.verbleibe[0]).not.toHaveProperty('betreuungsstelle_id');
  });

  it('geht das Recht an der Betreuung weg, geht die gewählte Stelle nicht still verloren', async () => {
    renderSeite();
    await openVerbleib();
    await waehle('Notunterkunft');
    await userEvent.click(await inBlick().findByRole('radio', { name: 'Turnhalle' }));
    stand.freigaben = { betreuung: { zugriff: false } };
    await reload();
    await waitFor(() =>
      expect(taste('R-001 in Notunterkunft melden')).toHaveAccessibleDescription(/Betreuung/),
    );
    await tippe('R-001 in Notunterkunft melden');
    expect(stand.schritte).toEqual([]);
    await waehle('ohne Stelle');
    await tippe('R-001 in Notunterkunft melden');
    await quittung('R-001 in Notunterkunft gemeldet');
    expect(stand.verbleibe[0]).not.toHaveProperty('betreuungsstelle_id');
  });

  it('wer die Betreuung nur lesen darf, sieht die Stelle gesperrt', async () => {
    stand.einsatz = {
      ...stand.einsatz,
      meine_rechte: rechteFuer('einsatzleitung').filter(
        (r) => r !== modulRecht('betreuung', 'write'),
      ),
    };
    renderSeite();
    await openVerbleib();
    await waehle('Notunterkunft');
    await userEvent.click(await inBlick().findByRole('radio', { name: 'Turnhalle' }));
    expect(flaeche('Turnhalle')).not.toBeChecked();
    expect(flaeche('Turnhalle')).toHaveAccessibleDescription(/Betreuung/);
    await userEvent.type(feld('Ziel'), 'Schule');
    await tippe('R-001 in Notunterkunft melden');
    await quittung('R-001 in Notunterkunft gemeldet');
    expect(stand.verbleibe[0]).toMatchObject({ ziel: 'Schule' });
    expect(stand.verbleibe[0]).not.toHaveProperty('betreuungsstelle_id');
  });

  it('ohne Betreuung geht sie ohne Stelle', async () => {
    stand.freigaben = { betreuung: { zugriff: false } };
    renderSeite();
    await openVerbleib();
    await waehle('Notunterkunft');
    expect(inBlick().queryByText('Turnhalle')).toBeNull();
    expect(stand.abrufe.filter((a) => /betreuung|care/.test(a))).toEqual([]);
    await tippe('R-001 in Notunterkunft melden');
    await quittung('R-001 in Notunterkunft gemeldet');
  });

  it('bleibt an seiner Person, auch über das Schließen, und steht an der Zeile', async () => {
    renderSeite();
    await openVerbleib();
    await waehle('Transport');
    await userEvent.type(feld('Rettungsmittel'), 'RTW Beckum');
    await tippe('Schließen');
    expect(await screen.findByRole('button', { name: /R-001.*Verbleib angefangen/ })).toBeVisible();
    await openBlick(/R-002/);
    await tippe(/^Verbleib erfassen/);
    expect(textfelder()).toEqual([]);
    await openBlick(/R-001/);
    expect(flaeche('SK I, akut')).toBeVisible();
    await tippe(/^Verbleib erfassen/);
    expect(feld('Rettungsmittel')).toHaveValue('RTW Beckum');
    await tippe('Verwerfen');
    expect(inBlick().queryByRole('textbox', { name: 'Rettungsmittel' })).toBeNull();
    expect(inBlick().getByRole('radio', { name: 'Transport' })).not.toBeChecked();
  });

  it('abgelehnt steht der Grund da, und jede Eingabe bleibt', async () => {
    stand.ablehnung.verbleib = [422, 'Ziel ist zu lang'];
    renderSeite();
    await openVerbleib();
    await waehle('verbleibt vor Ort');
    await userEvent.type(feld('Ziel'), 'Halle 3');
    await tippe('R-001 vor Ort belassen');
    expect(await inBlick().findByRole('alert')).toHaveTextContent(
      'Verbleib von R-001 nicht eingetragen: Ziel ist zu lang',
    );
    expect(feld('Ziel')).toHaveValue('Halle 3');
    await tippe('Zurück zum Sichten');
    expect(inBlick().getByRole('alert')).toBeVisible();
  });

  it('ohne Netz ist er vorgemerkt, in der Liste und im Seitenblick', async () => {
    renderSeite();
    await openVerbleib();
    act(() => setzeOnline(false));
    await waehle('Transport');
    await userEvent.type(feld('Rettungsmittel'), 'RTW Beckum');
    await tippe('R-001: Transport vormerken');
    await quittung('R-001: Transport vorgemerkt, ohne Netz');
    expect(blick()).toHaveTextContent('Verbleib vorgemerkt');
    expect(screen.getByRole('button', { name: /R-001.*Verbleib vorgemerkt/ })).toBeVisible();
    expect(stand.schritte).toEqual([]);
  });

  it('ein Doppeltipp auf „Verbleib erfassen“ wählt keine Art', async () => {
    renderSeite();
    await openBlick(/R-001/);
    const weiter = armRiegel();
    await tippe(/^Verbleib erfassen/);
    await waehle('Transport');
    expect(inBlick().getByRole('radio', { name: 'Transport' })).not.toBeChecked();
    weiter();
    await waehle('Transport');
    expect(inBlick().getByRole('radio', { name: 'Transport' })).toBeChecked();
  });

  it('solange eine Handlung offen ist, sichten die Kürzel nicht', async () => {
    renderSeite();
    await openVerbleib();
    await userEvent.keyboard('1');
    await tippe('Zurück zum Sichten');
    expect(flaeche('SK I, akut')).not.toBeChecked();
  });

  it('solange eine Handlung offen ist, führt keine Taste aus ihr heraus', async () => {
    renderSeite();
    await openVerbleib();
    await waehle('Transport');
    // Danach steht der Fokus auf der Gruppe, auf keiner Taste.
    await userEvent.click(await inBlick().findByRole('button', { name: /^Ahlen 1\/83-1/ }));
    await userEvent.keyboard('{Enter}{ArrowDown}');
    expect(ort()).toBe('personen?blick=101');
    expect(feld('Rettungsmittel')).toHaveValue('Ahlen 1/83-1');
    // „Weitere Angaben“ klappt der Browser mit der Eingabetaste selbst auf: Niemand nimmt sie ihm weg.
    const klappe = inBlick().getByText('Weitere Angaben').closest('summary')!;
    klappe.focus();
    expect(fireEvent.keyDown(klappe, { key: 'Enter' })).toBe(true);
    expect(ort()).toBe('personen?blick=101');
  });

  it('ohne Schreibrecht steht keine Handlung da', async () => {
    stand.einsatz = { ...stand.einsatz, meine_rechte: rechteFuer('beobachter') };
    renderSeite();
    await openBlick(/R-001/);
    await waitFor(() => expect(inBlick().queryByRole('radio')).toBeNull());
    for (const name of [/Verbleib/, /Hilfsstelle/, /Notiz/])
      expect(inBlick().queryByRole('button', { name })).toBeNull();
    expect(taste('Akte öffnen')).toBeVisible();
  });
});

describe('Übergabe', () => {
  const UNTERWEGS = {
    versorgung: 'unterwegs' as const,
    aktuelle_verbleib_art: 'transport' as const,
    aktuelles_verbleib_ziel: 'Klinikum Mitte',
    aktuelles_einsatz_fahrzeug_id: 51,
  };

  it('gibt es nur bei laufendem Eigentransport', async () => {
    renderSeite();
    await openBlick(/R-001/);
    expect(inBlick().queryByRole('button', { name: /^Übergabe/ })).toBeNull();
  });

  it('drei Griffe, Ziel und Fahrzeug stehen schon da', async () => {
    stand.personen = [person(1, UNTERWEGS)];
    renderSeite();
    await openBlick(/R-001/);
    await tippe('Übergabe quittieren');
    expect(feld('Ziel')).toHaveValue('Klinikum Mitte');
    await tippe('Übergabe von R-001 quittieren');
    await quittung('R-001: Übergabe quittiert');
    expect(stand.verbleibe).toEqual([
      expect.objectContaining({
        status: 'uebergeben',
        einsatz_fahrzeug_id: 51,
        ziel: 'Klinikum Mitte',
      }),
    ]);
    expect(stand.verbleibe[0]).not.toHaveProperty('zeitpunkt_at');
  });

  it('ein geleertes Ziel sagt, welches gilt', async () => {
    stand.personen = [person(1, UNTERWEGS)];
    renderSeite();
    await openBlick(/R-001/);
    await tippe('Übergabe quittieren');
    await userEvent.clear(feld('Ziel'));
    expect(feld('Ziel')).toHaveAttribute('placeholder', 'Klinikum Mitte');
    await tippe('Übergabe von R-001 quittieren');
    await quittung('R-001: Übergabe quittiert');
    expect(stand.verbleibe).toEqual([expect.objectContaining({ ziel: 'Klinikum Mitte' })]);
  });

  it('eine unlesbare Zeit hält sie auf', async () => {
    stand.personen = [person(1, UNTERWEGS)];
    renderSeite();
    await openBlick(/R-001/);
    await tippe('Übergabe quittieren');
    await userEvent.type(feld('Übergeben um'), 'abc');
    await tippe('Übergabe von R-001 quittieren');
    expect(await inBlick().findByText('Zeit nicht lesbar. Beispiel: 1405')).toBeVisible();
    expect(stand.schritte).toEqual([]);
  });
});
