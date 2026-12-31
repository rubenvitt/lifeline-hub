import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Auftrag } from '../../api/types';
import { TEST_VORSCHLAEGE } from '../../test/fuehrungsfunktionen';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
import { auftrag, empfaenger } from './auftragFixture';
import { StellenWahl } from './StellenWahl';

const einheiten = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `Trupp ${i + 1}` }));

beforeEach(() => {
  server.use(
    http.get('/api/incidents/7/sectors', () => HttpResponse.json([{ id: 5, name: 'Nord' }])),
    http.get('/api/incidents/7/units', () => HttpResponse.json(einheiten(2))),
  );
});

let wert: readonly string[] = [];
function Halter({ auftraege = [], fehler }: { auftraege?: Auftrag[]; fehler?: string }) {
  const [stand, setStand] = useState({ empfaenger: [] as string[], suche: '' });
  wert = stand.empfaenger;
  return (
    <StellenWahl
      einsatzId={7}
      vorschlaege={TEST_VORSCHLAEGE}
      wert={stand.empfaenger}
      suche={stand.suche}
      onWert={(neu) => setStand((alt) => ({ ...alt, ...neu }))}
      auftraege={auftraege}
      max={3}
      fehler={fehler}
    />
  );
}
const zeige = (props: Parameters<typeof Halter>[0] = {}) =>
  renderMitProviders(<Halter {...props} />);
const gruppe = () => screen.getByRole('group', { name: 'An wen' });
const stellen = () =>
  within(gruppe())
    .getAllByRole('checkbox')
    .map((e) => e.textContent);
const waehle = async (name: string) =>
  userEvent.click(await screen.findByRole('checkbox', { name }));
const suche = () => screen.getByRole('textbox', { name: 'Andere Stelle suchen oder eintippen' });

describe('StellenWahl', () => {
  it('bietet Abschnitte und Einheiten gleich an, Funktionen erst über die Suche', async () => {
    zeige();
    await screen.findByRole('checkbox', { name: 'Trupp 1' });
    expect(stellen()).toEqual(['Nord', 'Trupp 1', 'Trupp 2']);
  });

  it('nimmt mehrere, mit einem Druck dazu und wieder weg; keine rückt dabei', async () => {
    zeige();
    await waehle('Trupp 2');
    await waehle('Nord');
    expect(wert).toEqual(['einheit:2', 'abschnitt:5']);
    expect(stellen()).toEqual(['Nord', 'Trupp 1', 'Trupp 2']);
    await waehle('Trupp 2');
    expect(wert).toEqual(['abschnitt:5']);
  });

  it('findet Funktionen über die Suche und nimmt Freitext nur auf Druck', async () => {
    zeige();
    await screen.findByRole('checkbox', { name: 'Trupp 1' });
    await userEvent.type(suche(), 'S3');
    await userEvent.click(await screen.findByRole('button', { name: /^S3/ }));
    expect(wert).toEqual(['funktion:s3']);
    expect(suche()).toHaveValue('');
    await userEvent.type(suche(), 'Bauhof{Enter}');
    expect(wert).toEqual(['funktion:s3']);
    await userEvent.click(screen.getByRole('button', { name: '„Bauhof“ als Freitext' }));
    expect(wert).toEqual(['funktion:s3', 'Bauhof']);
    // Was über die Suche kam, steht danach bei den anderen und lässt sich dort wegnehmen.
    await waehle('Bauhof');
    expect(wert).toEqual(['funktion:s3']);
  });

  it('nimmt mit Enter den einzigen Treffer', async () => {
    zeige();
    await screen.findByRole('checkbox', { name: 'Trupp 1' });
    await userEvent.type(suche(), 'nor{Enter}');
    expect(wert).toEqual(['abschnitt:5']);
  });

  it('stellt voran, wer schon Aufträge hat, und nennt den Rest als Zahl', async () => {
    server.use(http.get('/api/incidents/7/units', () => HttpResponse.json(einheiten(9))));
    zeige({ auftraege: [auftrag(1, { empfaenger: [empfaenger(8)] })] });
    await screen.findByRole('checkbox', { name: 'Trupp 8' });
    expect(stellen()).toEqual(['Trupp 8', 'Nord', 'Trupp 1', 'Trupp 2', 'Trupp 3', 'Trupp 4']);
    expect(screen.getByText('4 weitere über die Suche')).toBeInTheDocument();
  });

  it('nimmt über der Grenze keine mehr und sagt es', async () => {
    server.use(http.get('/api/incidents/7/units', () => HttpResponse.json(einheiten(4))));
    zeige();
    for (const name of ['Trupp 1', 'Trupp 2', 'Trupp 3', 'Trupp 4']) await waehle(name);
    expect(wert).toHaveLength(3);
    expect(screen.getByText('Mehr als 3 Stellen gehen nicht.')).toBeInTheDocument();
  });

  it('nennt den Fehler an der Gruppe', async () => {
    zeige({ fehler: 'Mindestens eine Stelle ist nötig.' });
    expect(gruppe()).toHaveAccessibleDescription('Mindestens eine Stelle ist nötig.');
  });

  it('sagt, wenn die Einheiten nicht laden, und nimmt weiter Freitext', async () => {
    server.use(
      http.get('/api/incidents/7/units', () => HttpResponse.json({ error: 'x' }, { status: 500 })),
    );
    zeige();
    expect(await screen.findByText(/^Einheiten: /)).toBeInTheDocument();
    await userEvent.type(suche(), 'Trupp 9');
    await userEvent.click(screen.getByRole('button', { name: '„Trupp 9“ als Freitext' }));
    expect(wert).toEqual(['Trupp 9']);
  });
});
