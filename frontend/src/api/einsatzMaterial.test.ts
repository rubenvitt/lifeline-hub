import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import {
  disponiereAdhoc,
  disponiereMaterial,
  loeseNachforderung,
  updateDisposition,
  verknuepfeNachforderung,
} from './einsatzMaterial';

/** Jede Anlage trägt ihre Kennung gegen den zweiten Druck (LLH-2695). */
const kennung = expect.any(String) as string;

/** Fängt den Körper des Material-POST ab. */
function faengeKoerper(): unknown[] {
  const koerper: unknown[] = [];
  server.use(
    http.post('/api/incidents/:id/material', async ({ request }) => {
      koerper.push(await request.json());
      return HttpResponse.json({ id: 1 }, { status: 201 });
    }),
  );
  return koerper;
}

describe('api/einsatzMaterial — Übernahme aus einer Nachforderung (LLH-1226 D1, D3)', () => {
  it('Ad-hoc mit Bezug sendet nachforderung_id, ohne ergaenzen', async () => {
    const koerper = faengeKoerper();
    await disponiereAdhoc(5, { bezeichnung: 'Tauchpumpe' }, 1, {
      art: 'geraet',
      ort: { einheit_id: 3 },
      nachforderungId: 4,
    });
    expect(koerper).toEqual([
      {
        adhoc: { bezeichnung: 'Tauchpumpe' },
        menge: 1,
        art: 'geraet',
        einheit_id: 3,
        nachforderung_id: 4,
        client_id: kennung,
      },
    ]);
  });

  it('bewusst ergänzen sendet ergaenzen: true neben dem Bezug', async () => {
    const koerper = faengeKoerper();
    await disponiereAdhoc(5, { bezeichnung: 'Sandsäcke' }, 800, {
      art: 'verbrauchsgut',
      nachforderungId: 4,
      ergaenzen: true,
    });
    expect(koerper).toEqual([
      {
        adhoc: { bezeichnung: 'Sandsäcke' },
        menge: 800,
        art: 'verbrauchsgut',
        nachforderung_id: 4,
        ergaenzen: true,
        client_id: kennung,
      },
    ]);
  });

  it('ohne Bezug bleibt der Körper wie bisher, auch beim Stamm-Material', async () => {
    const koerper = faengeKoerper();
    await disponiereAdhoc(5, { bezeichnung: 'Decken' }, 2, { ergaenzen: false });
    await disponiereMaterial(5, 9, 2, { ort: { uhs_id: 1 } });
    expect(koerper).toEqual([
      { adhoc: { bezeichnung: 'Decken' }, menge: 2, client_id: kennung },
      { material_id: 9, menge: 2, uhs_id: 1, client_id: kennung },
    ]);
  });

  it('Stamm-Material nimmt den Bezug ebenso', async () => {
    const koerper = faengeKoerper();
    await disponiereMaterial(5, 9, 1, { nachforderungId: 4, ergaenzen: true });
    expect(koerper).toEqual([
      { material_id: 9, menge: 1, nachforderung_id: 4, ergaenzen: true, client_id: kennung },
    ]);
  });
});

describe('api/einsatzMaterial — vorhandenen Posten verknüpfen (LLH-1259 D1)', () => {
  it('sendet die Nachforderung an den eigenen Schreibweg, ergaenzen nur als true', async () => {
    const aufrufe: { pfad: string; koerper: unknown }[] = [];
    server.use(
      http.post('/api/incidents/:id/material/:em/resource-request', async ({ request, params }) => {
        aufrufe.push({
          pfad: `${String(params.id)}/${String(params.em)}`,
          koerper: await request.json(),
        });
        return HttpResponse.json({ id: Number(params.em) });
      }),
    );
    await verknuepfeNachforderung(5, 7, 4, false);
    await verknuepfeNachforderung(5, 8, 4, true);
    expect(aufrufe).toEqual([
      { pfad: '5/7', koerper: { nachforderung_id: 4 } },
      { pfad: '5/8', koerper: { nachforderung_id: 4, ergaenzen: true } },
    ]);
  });
});

describe('api/einsatzMaterial — Fehlzuordnung lösen (LLH-1403 D1)', () => {
  it('sendet DELETE auf den Bezug, ohne Körper', async () => {
    const aufrufe: { pfad: string; koerper: string }[] = [];
    server.use(
      http.delete(
        '/api/incidents/:id/material/:em/resource-request',
        async ({ request, params }) => {
          aufrufe.push({
            pfad: `${String(params.id)}/${String(params.em)}`,
            koerper: await request.text(),
          });
          return HttpResponse.json({ id: Number(params.em), nachforderung_id: null });
        },
      ),
    );
    await expect(loeseNachforderung(5, 7)).resolves.toMatchObject({ id: 7 });
    expect(aufrufe).toEqual([{ pfad: '5/7', koerper: '' }]);
  });
});

describe('api/einsatzMaterial — Altwert am PATCH (LLH-1945)', () => {
  it('legt `erwartet` in den Körper, `nurWennFrei` bleibt in der Adresse', async () => {
    const aufrufe: { url: string; koerper: unknown }[] = [];
    server.use(
      http.patch('/api/incidents/:id/material/:em', async ({ request }) => {
        const url = new URL(request.url);
        aufrufe.push({ url: `${url.pathname}${url.search}`, koerper: await request.json() });
        return HttpResponse.json({ id: 7 });
      }),
    );
    await updateDisposition(5, 7, { bemerkung: 'Tor 3' }, { erwartet: { bemerkung: null } });
    await updateDisposition(5, 7, { einheit_id: null }, { nurWennFrei: true });
    expect(aufrufe).toEqual([
      {
        url: '/api/incidents/5/material/7',
        koerper: { bemerkung: 'Tor 3', erwartet: { bemerkung: null } },
      },
      { url: '/api/incidents/5/material/7?nur_wenn_frei=1', koerper: { einheit_id: null } },
    ]);
  });
});
