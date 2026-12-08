import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import {
  confirmHelferGeraet,
  createOrgQr,
  deactivateHelferGeraet,
  deleteHelferGeraet,
  loadHelferGeraete,
  loadOrgQrStand,
  orgQrAdresse,
  orgQrHost,
  reactivateHelferGeraet,
  rejectHelferGeraet,
  revokeOrgQr,
} from './helferGeraete';

describe('orgQrAdresse', () => {
  it('baut <origin>/helfer-org#<CODE>', () => {
    expect(orgQrAdresse('K7RM4QX2', null, 'https://hub.example')).toBe(
      'https://hub.example/helfer-org#K7RM4QX2',
    );
  });
  it('nimmt die Adresse des Servers, wenn er eine nennt', () => {
    expect(orgQrAdresse('K7RM4QX2', 'https://x.example/helfer-org#K7RM4QX2', 'https://hub')).toBe(
      'https://x.example/helfer-org#K7RM4QX2',
    );
  });
});

describe('orgQrHost', () => {
  it('nimmt Host und Port ohne Schema und Pfad', () => {
    expect(orgQrHost('https://hub.example/helfer-org#K7RM4QX2')).toBe('hub.example');
    expect(orgQrHost('https://elw.local:8443/helfer-org#K7RM4QX2')).toBe('elw.local:8443');
  });
  it('lässt eine unlesbare Adresse stehen', () => {
    expect(orgQrHost('kein link')).toBe('kein link');
  });
});

describe('api/helferGeraete', () => {
  it('liest Liste und Stand', async () => {
    server.use(
      http.get('/api/helper-devices', () => HttpResponse.json([])),
      http.get('/api/helper-devices/invitations', () => HttpResponse.json(null)),
    );
    expect(await loadHelferGeraete()).toEqual([]);
    expect(await loadOrgQrStand()).toBeNull();
  });

  it('ruft die Aktionen auf den Routen auf', async () => {
    const aufrufe: string[] = [];
    const merke = (r: Request) => aufrufe.push(`${r.method} ${new URL(r.url).pathname}`);
    server.use(
      http.post('/api/helper-devices/invitations', ({ request }) => {
        merke(request);
        return HttpResponse.json({ code: 'K7RM4QX2', url: null }, { status: 201 });
      }),
      http.post(/\/api\/helper-devices\/.+/, ({ request }) => {
        merke(request);
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete('/api/helper-devices/:id', ({ request }) => {
        merke(request);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    expect(await createOrgQr()).toEqual({ code: 'K7RM4QX2', url: null });
    await revokeOrgQr();
    await confirmHelferGeraet(3);
    await rejectHelferGeraet(3);
    await deactivateHelferGeraet(3);
    await reactivateHelferGeraet(3);
    await deleteHelferGeraet(3);
    expect(aufrufe).toEqual([
      'POST /api/helper-devices/invitations',
      'POST /api/helper-devices/invitations/revoke',
      'POST /api/helper-devices/3/confirm',
      'POST /api/helper-devices/3/reject',
      'POST /api/helper-devices/3/deactivate',
      'POST /api/helper-devices/3/reactivate',
      'DELETE /api/helper-devices/3',
    ]);
  });
});
