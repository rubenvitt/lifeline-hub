import { act, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { usePlatzAdresse } from './platzAdresse';

/** Eine Liste mit Filter in der Adresse; die Akte steht an einer eigenen Adresse. */
function start(eintraege: string[] = ['/vorher', '/kraefte?frage=offen']) {
  const stand: { platz?: ReturnType<typeof usePlatzAdresse> } = {};
  function Seite() {
    stand.platz = usePlatzAdresse('/kraefte?frage=offen');
    return null;
  }
  const router = createMemoryRouter([{ path: '*', element: <Seite /> }], {
    initialEntries: eintraege,
    initialIndex: eintraege.length - 1,
  });
  render(<RouterProvider router={router} />);
  return {
    router,
    hier: () => router.state.location.pathname + router.state.location.search,
    open: (pfad: string) => act(async () => stand.platz!.open(pfad)),
    close: () => act(async () => stand.platz!.close()),
    closeRoh: () => stand.platz!.close(),
    zurueck: () => act(() => router.navigate(-1)),
    vor: () => act(() => router.navigate(1)),
  };
}

describe('Der offene Platz in der Adresse', () => {
  it('Öffnen ist ein Schritt im Verlauf, Zurück schließt', async () => {
    const s = start();
    await s.open('/einheiten/5');
    expect(s.hier()).toBe('/einheiten/5');
    await s.zurueck();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('Schließen geht zur Liste zurück, dahinter bleibt keine offene Akte im Weg', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await s.open('/einheiten/6');
    await s.open('/einheiten/7');
    expect(s.hier()).toBe('/einheiten/7');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
  });

  it('zwischen zwei Akten führt Zurück zur vorigen, und Schließen zählt richtig weiter', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await s.open('/einheiten/6');
    await s.zurueck();
    expect(s.hier()).toBe('/einheiten/5');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
  });

  it('direkt geöffnet ersetzt Schließen den Eintrag, statt die App zu verlassen', async () => {
    const s = start(['/vorher', '/einheiten/5']);
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.zurueck();
    expect(s.hier()).toBe('/vorher');
  });

  it('auch nach einer zweiten Akte hinter der direkt geöffneten', async () => {
    const s = start(['/vorher', '/einheiten/5']);
    await s.open('/einheiten/6');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('dieselbe Akte noch einmal gedrückt ist kein Schritt', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await s.open('/einheiten/5');
    await s.zurueck();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });

  it('zweimal schnell geschlossen verlässt die Seite nicht', async () => {
    const s = start();
    await s.open('/einheiten/5');
    await act(async () => {
      // Beide Drücke fallen, bevor der Router den Rückschritt gezeichnet hat.
      s.closeRoh();
      s.closeRoh();
    });
    expect(s.hier()).toBe('/kraefte?frage=offen');
    await s.vor();
    expect(s.hier()).toBe('/einheiten/5');
    await s.close();
    expect(s.hier()).toBe('/kraefte?frage=offen');
  });
});
