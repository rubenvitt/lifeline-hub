import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bereinigt,
  einsatzIdAusPfad,
  kanalName,
  oeffneArbeitsplatzKanal,
  type ArbeitsplatzNachricht,
} from './kanal';

afterEach(() => vi.unstubAllGlobals());

async function warteAuf(bedingung: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !bedingung(); i++) {
    await new Promise((r) => setTimeout(r, 5));
  }
}

const ruhe = () => new Promise((r) => setTimeout(r, 30));

const STAND = { pfad: '/einsaetze/5/lagekarte', einsatzId: 5, bedientAm: 1, sichtbar: true };

describe('Arbeitsplatz-Kanal (LLH-2727)', () => {
  it('stellt Nachrichten an das andere Fenster derselben Anmeldung zu, nicht an sich selbst', async () => {
    const links = oeffneArbeitsplatzKanal(7, 'links')!;
    const rechts = oeffneArbeitsplatzKanal(7, 'rechts')!;
    const beiLinks: ArbeitsplatzNachricht[] = [];
    const beiRechts: ArbeitsplatzNachricht[] = [];
    links.abonniere((n) => beiLinks.push(n));
    rechts.abonniere((n) => beiRechts.push(n));
    try {
      links.sende({ art: 'hallo', stand: STAND });
      links.sende({ art: 'einsatz', einsatzId: 9 });
      await warteAuf(() => beiRechts.length === 2);
      await ruhe();
      expect(beiRechts).toEqual([
        { art: 'hallo', von: 'links', stand: STAND },
        { art: 'einsatz', von: 'links', einsatzId: 9 },
      ]);
      expect(beiLinks).toEqual([]);
    } finally {
      links.schliesse();
      rechts.schliesse();
    }
  });

  it('trennt Anmeldungen: eine andere Benutzer-ID hört nichts', async () => {
    const eins = oeffneArbeitsplatzKanal(7, 'a')!;
    const fremd = oeffneArbeitsplatzKanal(8, 'b')!;
    const gehoert: ArbeitsplatzNachricht[] = [];
    fremd.abonniere((n) => gehoert.push(n));
    try {
      eins.sende({ art: 'tschuess' });
      await ruhe();
      expect(gehoert).toEqual([]);
      expect(kanalName(7)).not.toBe(kanalName(8));
    } finally {
      eins.schliesse();
      fremd.schliesse();
    }
  });

  it('lässt fremde Felder und unbekannte Arten fallen', async () => {
    const fenster = oeffneArbeitsplatzKanal(7, 'ich')!;
    const gehoert: ArbeitsplatzNachricht[] = [];
    fenster.abonniere((n) => gehoert.push(n));
    const roh = new BroadcastChannel(kanalName(7));
    try {
      roh.postMessage({ art: 'einsatz', von: 'x', einsatzId: 3, name: 'Musterperson' });
      roh.postMessage({ art: 'unbekannt', von: 'x' });
      roh.postMessage({ art: 'einsatz', von: 'x', einsatzId: '3' });
      roh.postMessage({ art: 'tschuess', von: 'ich' });
      await warteAuf(() => gehoert.length >= 1);
      await ruhe();
      expect(gehoert).toEqual([{ art: 'einsatz', von: 'x', einsatzId: 3 }]);
    } finally {
      roh.close();
      fenster.schliesse();
    }
  });

  it('sendet nach dem Schließen nichts mehr', async () => {
    const links = oeffneArbeitsplatzKanal(7, 'links')!;
    const rechts = oeffneArbeitsplatzKanal(7, 'rechts')!;
    const gehoert: ArbeitsplatzNachricht[] = [];
    rechts.abonniere((n) => gehoert.push(n));
    try {
      links.schliesse();
      links.sende({ art: 'tschuess' });
      await ruhe();
      expect(gehoert).toEqual([]);
    } finally {
      rechts.schliesse();
    }
  });

  it('ohne BroadcastChannel gibt es keinen Kanal (stiller Rückfall)', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    expect(oeffneArbeitsplatzKanal(7, 'x')).toBeNull();
  });
});

describe('bereinigt', () => {
  it('prüft den Stand', () => {
    expect(bereinigt({ art: 'stand', von: 'x', stand: { ...STAND, extra: 1 } })).toEqual({
      art: 'stand',
      von: 'x',
      stand: STAND,
    });
    expect(bereinigt({ art: 'stand', von: 'x', stand: { ...STAND, pfad: 'http://x' } })).toBeNull();
    expect(bereinigt({ art: 'stand', von: 'x', stand: { ...STAND, einsatzId: null } })).toEqual({
      art: 'stand',
      von: 'x',
      stand: { ...STAND, einsatzId: null },
    });
    expect(bereinigt({ art: 'hallo', von: '', stand: STAND })).toBeNull();
    expect(bereinigt(null)).toBeNull();
  });
});

describe('einsatzIdAusPfad', () => {
  it.each([
    ['/einsaetze/5', 5],
    ['/einsaetze/5/lagekarte', 5],
    ['/einsaetze/12/stab/funkplan', 12],
    ['/einsaetze', null],
    ['/einsaetze/neu', null],
    ['/einsaetze/0', null],
    ['/admin/einsaetze/5', null],
    ['/einsaetze/5x', null],
  ])('%s → %s', (pfad, id) => {
    expect(einsatzIdAusPfad(pfad)).toBe(id);
  });
});
