import { http, HttpResponse, type JsonBodyType } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import { ApiError } from './client';
import { disponiereAdhoc as legeFahrzeugAn } from './einsatzFahrzeuge';
import { disponiereAdhoc as legeMaterialAn, teileAuf } from './einsatzMaterial';
import { disponiereAdhoc as legePersonAn } from './einsatzPersonal';
import { mitKennung } from './kennungJeEingabe';

/** Fängt die Körper an `pfad` ab; die ersten `ohneAntwort` Anfragen enden ohne Antwort. */
function faenge(pfad: string, ohneAntwort = 0, antwort: JsonBodyType = { id: 1 }) {
  const koerper: Record<string, unknown>[] = [];
  server.use(
    http.post(pfad, async ({ request }) => {
      koerper.push((await request.json()) as Record<string, unknown>);
      if (koerper.length <= ohneAntwort) return HttpResponse.error();
      return HttpResponse.json(antwort, { status: 201 });
    }),
  );
  return koerper;
}

const kennungen = (koerper: Record<string, unknown>[]) => koerper.map((k) => k.client_id);

describe('mitKennung (LLH-2695)', () => {
  it('hält die Kennung nach einem Fehler und erneuert sie erst nach dem Erfolg', async () => {
    const gesehen: string[] = [];
    const send = (fehler?: unknown) => (id: string) => {
      gesehen.push(id);
      return fehler ? Promise.reject(fehler) : Promise.resolve(id);
    };
    const abdruck = ['probe', 1, { name: 'Anna' }];
    await expect(mitKennung(abdruck, send(new Error('weg')))).rejects.toThrow('weg');
    await expect(mitKennung(abdruck, send(new ApiError(500, 'kaputt')))).rejects.toThrow();
    await mitKennung(abdruck, send());
    await mitKennung(abdruck, send());
    expect(gesehen[0]).toBe(gesehen[1]);
    expect(gesehen[1]).toBe(gesehen[2]);
    expect(gesehen[3]).not.toBe(gesehen[2]);
  });

  it('gibt einer anderen Eingabe eine eigene Kennung', async () => {
    const gesehen: string[] = [];
    const scheitert = (id: string) => {
      gesehen.push(id);
      return Promise.reject(new Error('weg'));
    };
    await expect(mitKennung(['probe', 2, { name: 'Anna' }], scheitert)).rejects.toThrow();
    await expect(mitKennung(['probe', 2, { name: 'Bert' }], scheitert)).rejects.toThrow();
    await expect(mitKennung(['probe', 3, { name: 'Anna' }], scheitert)).rejects.toThrow();
    expect(new Set(gesehen).size).toBe(3);
  });
});

describe('zweiter Druck nach verlorener Antwort (LLH-2695)', () => {
  it('Person: derselbe Name geht mit derselben Kennung noch einmal hinaus', async () => {
    const koerper = faenge('/api/incidents/:id/personnel', 1);
    await expect(legePersonAn(7, { name: 'Erika' })).rejects.toThrow();
    await legePersonAn(7, { name: 'Erika' });
    await legePersonAn(7, { name: 'Erika' });
    const [erste, zweite, dritte] = kennungen(koerper);
    expect(koerper[0]).toEqual({ adhoc: { name: 'Erika' }, client_id: erste });
    expect(zweite).toBe(erste);
    expect(dritte).not.toBe(erste);
  });

  it('Fahrzeug: wie die Person', async () => {
    const koerper = faenge('/api/incidents/:id/vehicles', 1);
    await expect(legeFahrzeugAn(7, { funkrufname: 'Florian 9' })).rejects.toThrow();
    await legeFahrzeugAn(7, { funkrufname: 'Florian 9' });
    const [erste, zweite] = kennungen(koerper);
    expect(typeof erste).toBe('string');
    expect(zweite).toBe(erste);
  });

  it('Material: dieselbe Menge am selben Ort ist dieselbe Eingabe, eine andere Menge nicht', async () => {
    const koerper = faenge('/api/incidents/:id/material', 2);
    const ort = { ort: { einheit_id: 3 } };
    await expect(legeMaterialAn(7, { bezeichnung: 'Feldbett' }, 4, ort)).rejects.toThrow();
    await expect(legeMaterialAn(7, { bezeichnung: 'Feldbett' }, 5, ort)).rejects.toThrow();
    await legeMaterialAn(7, { bezeichnung: 'Feldbett' }, 4, ort);
    const [vier, fuenf, nochmalVier] = kennungen(koerper);
    expect(nochmalVier).toBe(vier);
    expect(fuenf).not.toBe(vier);
    expect(koerper[0]).toEqual({
      adhoc: { bezeichnung: 'Feldbett' },
      menge: 4,
      einheit_id: 3,
      client_id: vier,
    });
  });

  it('Teilen: nach neuem Stand des Postens ist es eine neue Eingabe', async () => {
    const koerper = faenge('/api/incidents/:id/material/:em/split', 1, [{ id: 1 }, { id: 2 }]);
    await expect(teileAuf(7, 44, 10, { einheit_id: 1 }, undefined, 50)).rejects.toThrow();
    // Kam das erste doch an, steht jetzt 40 da: bewusst noch einmal zu teilen ist neu.
    await teileAuf(7, 44, 10, { einheit_id: 1 }, undefined, 40);
    await teileAuf(7, 44, 10, { einheit_id: 1 }, undefined, 50);
    const [erste, neuerStand, zweiterDruck] = kennungen(koerper);
    expect(neuerStand).not.toBe(erste);
    expect(zweiterDruck).toBe(erste);
    expect(koerper[0]).toEqual({ menge: 10, einheit_id: 1, client_id: erste });
  });
});
