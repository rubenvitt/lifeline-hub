import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import {
  ladeOrgEinstellungen,
  speichereOrgEinstellungen,
  ladeOrgModulEinstellungen,
  setzeOrgModulEinstellung,
  setzeFremdebenenLan,
  setzeGeocoder,
} from './orgEinstellungen';
import type { OrgEinstellungen, OrgEinstellungenUpdate } from './types';

const beispielAnzeige: OrgEinstellungen = {
  org_id: 1,
  aufbewahrung_kategorien: [],
  zeitzone: 'Europe/Berlin',
  zeitdarstellung: 'taktisch',
  einheiten: 'metrisch',
  koordinatenformat: 'wgs84',
  retention_dauer_tage: 30,
  etb_nummer_praefix: 'ETB',
  meldung_nummer_praefix: 'M',
  auftrag_nummer_praefix: 'A',
  meldung_bestaetigung_frist_min: 10,
  auftrag_quittierung_frist_min: 15,
  auto_etb_eintraege: 1,
  geocoder_url: null,
  fremdebenen_lan_erlaubt: false,
  ortung_im_einsatz: false,
  ortung_personen: false,
  trainingsmodus: true,
  geaendert_at: '2026-06-19 12:00:00',
  geaendert_von: 1,
};

describe('ladeOrgEinstellungen', () => {
  it('sendet GET an /api/org-settings und liefert das Objekt', async () => {
    server.use(http.get('/api/org-settings', () => HttpResponse.json(beispielAnzeige)));
    await expect(ladeOrgEinstellungen()).resolves.toEqual(beispielAnzeige);
  });

  it('liefert auch Objekte mit null-Feldern korrekt', async () => {
    const leer: OrgEinstellungen = {
      org_id: 1,
      aufbewahrung_kategorien: [],
      zeitzone: null,
      zeitdarstellung: null,
      einheiten: null,
      koordinatenformat: null,
      pzc_liste: null,
      retention_dauer_tage: null,
      skelett_dauer_tage: null,
      nachbereitung_tage: null,
      etb_nummer_praefix: null,
      meldung_nummer_praefix: null,
      auftrag_nummer_praefix: null,
      einsatz_nummer_praefix: null,
      meldung_bestaetigung_frist_min: null,
      auftrag_quittierung_frist_min: null,
      auto_etb_eintraege: null,
      geocoder_url: null,
      fremdebenen_lan_erlaubt: false,
      ortung_im_einsatz: false,
      ortung_personen: false,
      trainingsmodus: true,
      geaendert_at: null,
      geaendert_von: null,
    };
    server.use(http.get('/api/org-settings', () => HttpResponse.json(leer)));
    await expect(ladeOrgEinstellungen()).resolves.toEqual(leer);
  });
});

describe('speichereOrgEinstellungen', () => {
  it('sendet PUT an /api/org-settings mit dem Update-Body', async () => {
    let empfangenerBody: unknown;
    const update: OrgEinstellungenUpdate = {
      zeitzone: 'UTC',
      zeitdarstellung: null,
      einheiten: null,
      koordinatenformat: null,
      pzc_liste: null,
      retention_dauer_tage: null,
      skelett_dauer_tage: null,
      nachbereitung_tage: null,
      etb_nummer_praefix: null,
      meldung_nummer_praefix: null,
      auftrag_nummer_praefix: null,
      einsatz_nummer_praefix: null,
      meldung_bestaetigung_frist_min: null,
      auftrag_quittierung_frist_min: null,
      rueckmeldung_frist_min: null,
      br_wartezeit_schwelle_min: null,
      auto_etb_eintraege: null,
      vorsichtung_verfahren: null,
    };
    server.use(
      http.put('/api/org-settings', async ({ request }) => {
        empfangenerBody = await request.json();
        return HttpResponse.json({
          ...update,
          geaendert_at: '2026-06-19 12:00:00',
          geaendert_von: 1,
          auto_etb_eintraege: null,
        });
      }),
    );
    const result = await speichereOrgEinstellungen(update);
    expect(empfangenerBody).toEqual(update);
    expect(result.zeitzone).toBe('UTC');
  });

  it('übergibt auto_etb_eintraege als boolean im Body', async () => {
    let empfangenerBody: unknown;
    const update: OrgEinstellungenUpdate = {
      zeitzone: null,
      zeitdarstellung: null,
      einheiten: null,
      koordinatenformat: null,
      pzc_liste: null,
      retention_dauer_tage: null,
      skelett_dauer_tage: null,
      nachbereitung_tage: null,
      etb_nummer_praefix: null,
      meldung_nummer_praefix: null,
      auftrag_nummer_praefix: null,
      einsatz_nummer_praefix: null,
      meldung_bestaetigung_frist_min: null,
      auftrag_quittierung_frist_min: null,
      rueckmeldung_frist_min: null,
      br_wartezeit_schwelle_min: null,
      auto_etb_eintraege: false,
      vorsichtung_verfahren: 'prior-2018',
    };
    server.use(
      http.put('/api/org-settings', async ({ request }) => {
        empfangenerBody = await request.json();
        return HttpResponse.json({
          ...update,
          auto_etb_eintraege: 0,
          geaendert_at: null,
          geaendert_von: null,
        });
      }),
    );
    await speichereOrgEinstellungen(update);
    expect((empfangenerBody as { auto_etb_eintraege: unknown }).auto_etb_eintraege).toBe(false);
  });
});

describe('ladeOrgModulEinstellungen', () => {
  it('sendet GET an /api/org-module-settings und liefert die Map', async () => {
    const map = {
      etb: { benoetigte_rolle: 'admin', sichtbar: true },
      lagebesprechung: { benoetigte_rolle: null, sichtbar: false },
    };
    server.use(http.get('/api/org-module-settings', () => HttpResponse.json(map)));
    await expect(ladeOrgModulEinstellungen()).resolves.toEqual(map);
  });

  it('liefert leere Map wenn keine Overrides gesetzt', async () => {
    server.use(http.get('/api/org-module-settings', () => HttpResponse.json({})));
    await expect(ladeOrgModulEinstellungen()).resolves.toEqual({});
  });
});

describe('setzeOrgModulEinstellung', () => {
  it('sendet PUT an /api/org-module-settings/:modulKey mit Rolle und Sichtbarkeit', async () => {
    let empfangenerBody: unknown;
    let empfangenerKey: string | undefined;
    server.use(
      http.put('/api/org-module-settings/:modulKey', async ({ request, params }) => {
        empfangenerBody = await request.json();
        empfangenerKey = params.modulKey as string;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await setzeOrgModulEinstellung('etb', { benoetigte_rolle: 'fuehrungskraft', sichtbar: false });
    expect(empfangenerKey).toBe('etb');
    expect(empfangenerBody).toEqual({ benoetigte_rolle: 'fuehrungskraft', sichtbar: false });
  });

  it('erlaubt null als Rolle (kein Rollen-Zwang)', async () => {
    let empfangenerBody: unknown;
    server.use(
      http.put('/api/org-module-settings/:modulKey', async ({ request }) => {
        empfangenerBody = await request.json();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await setzeOrgModulEinstellung('lagekarte', { benoetigte_rolle: null, sichtbar: true });
    expect(empfangenerBody).toEqual({ benoetigte_rolle: null, sichtbar: true });
  });

  it('gibt void zurück (204 No Content)', async () => {
    server.use(
      http.put('/api/org-module-settings/:modulKey', () => new HttpResponse(null, { status: 204 })),
    );
    const result = await setzeOrgModulEinstellung('etb', {
      benoetigte_rolle: 'admin',
      sichtbar: true,
    });
    expect(result).toBeUndefined();
  });
});

describe('setzeFremdebenenLan', () => {
  it('sendet PUT an /api/org-settings/foreign-layers/lan nur mit dem Schalter (LLH-2131)', async () => {
    let empfangen: unknown;
    server.use(
      http.put('/api/org-settings/foreign-layers/lan', async ({ request }) => {
        empfangen = await request.json();
        return HttpResponse.json({ ...beispielAnzeige, fremdebenen_lan_erlaubt: true });
      }),
    );
    const antwort = await setzeFremdebenenLan(true);
    expect(empfangen).toEqual({ allowed: true });
    expect(antwort.fremdebenen_lan_erlaubt).toBe(true);
  });
});

describe('setzeGeocoder', () => {
  it('sendet PUT an /api/org-settings/geocoder nur mit der URL (LLH-2183)', async () => {
    let empfangen: unknown;
    server.use(
      http.put('/api/org-settings/geocoder', async ({ request }) => {
        empfangen = await request.json();
        return HttpResponse.json({ ...beispielAnzeige, geocoder_url: 'http://x.de' });
      }),
    );
    const antwort = await setzeGeocoder('http://x.de');
    expect(empfangen).toEqual({ url: 'http://x.de' });
    expect(antwort.geocoder_url).toBe('http://x.de');
  });
});
