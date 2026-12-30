import { blendeAus, istAusgeblendet } from '../alarm/benachrichtigungGedaechtnis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Person } from '../api/types';
import { ortCacheRaeumen, ortKeyVon, setzeOrt } from '../anzeige/ortCache';
import {
  liesErfassungsSitzungswert,
  schreibeErfassungsSitzungswert,
} from '../components/erfassungsSitzung';
import { entwuerfeLeerenFuerTests, entwurfSpeichern } from '../etb/entwuerfe/entwurfStore';
import type { EtbEntwurf } from '../etb/entwuerfe/entwurfModell';
import { rohLesen } from '../test/rohIdb';
import { ladeZuletzt, merkeZuletzt } from '../stammdaten/zuletztVerwendet';
import { loadGemerkteStelle, saveGemerkteStelle } from '../verpflegung/stellenGedaechtnis';
import {
  isStartlisteAusgeblendet,
  saveStartlisteAusgeblendet,
} from '../pages/fuehrung/startlisteSpeicher';
import { geraetFuerBenutzerRaeumen, geraetPlatteRaeumen, geraetRaeumen } from './geraetRaeumung';
import {
  gemerkterInhalt,
  inhalteRaeumen,
  merkeInhaltFuerTests,
} from '../alarm/hinweisInhaltSpeicher';
import {
  queueEinreihen,
  queueLeerenFuerTests,
  schreibaktionEinreihen,
  schreibaktionenLaden,
  schreibaktionPersonAbschliessen,
} from './queue';
import { ladeGedaechtnis, speichereGedaechtnis } from '../wetter/unwetterGedaechtnis';
import { loadStoredQueueZaehler, saveQueueZaehler } from './queueZaehlerMerker';

const A = 11;
const B = 22;

function entwurf(over: Partial<EtbEntwurf> = {}): EtbEntwurf {
  const jetzt = new Date().toISOString();
  return {
    id: 'e-a',
    benutzer_id: A,
    einsatz_id: 7,
    inhalt: 'Pumpe 2 ausgefallen',
    typ: 'meldung',
    erstellt_at: jetzt,
    geaendert_at: jetzt,
    ...over,
  };
}

async function quittungAnlegen(benutzerId: number): Promise<void> {
  await schreibaktionEinreihen(benutzerId, 7, {
    art: 'person',
    daten: { name: 'Muster', status: 'erfasst', client_id: `q-${benutzerId}` },
  });
  const [zeile] = await schreibaktionenLaden(benutzerId, 7);
  const person = { id: 1, name: 'Muster', status: 'erfasst' } as unknown as Person;
  await schreibaktionPersonAbschliessen(benutzerId, zeile, person);
}

/** Alles, was eine Person auf dem Gerät hinterlässt, dazu ein offener Queue-Eintrag. */
async function geraetBefuellen(): Promise<void> {
  await entwurfSpeichern(entwurf());
  await quittungAnlegen(A);
  await setzeOrt(ortKeyVon(51.16, 10.45), 'Hauptstr. 5, Musterstadt');
  schreibeErfassungsSitzungswert(7, 'person', 'antreff_ort', 'Sammelstelle Süd');
  saveGemerkteStelle(7, 21);
  saveStartlisteAusgeblendet(7);
  sessionStorage.setItem('lfh:liste:personen:7', 'q=Meier');
  merkeZuletzt('funkrufname', 'Polizei vor Ort');
  blendeAus(40);
  saveQueueZaehler(A, { ausstehend: 1, abgelehnt: 0, nicht_zugeordnet: 0 });
  await queueEinreihen(A, 7, { typ: 'meldung', inhalt: 'offline vorgemerkt', client_id: 'etb-a' });
}

beforeEach(async () => {
  await entwuerfeLeerenFuerTests();
  await queueLeerenFuerTests();
  await ortCacheRaeumen();
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('geraetRaeumen (LFH-767)', () => {
  it('Abmelden räumt Entwurf, Quittung, Ortscache und Erfassungswerte — die Queue bleibt', async () => {
    await geraetBefuellen();

    await geraetRaeumen('abmelden');

    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toEqual([]);
    expect(await rohLesen('lifeline-offline', 'personErfassungsQuittungen')).toEqual([]);
    expect(await rohLesen('lifeline-ortcache', 'ortsnamen')).toEqual([]);
    expect(liesErfassungsSitzungswert(7, 'person', 'antreff_ort')).toBeUndefined();
    expect(loadGemerkteStelle(7)).toBeNull();
    expect(isStartlisteAusgeblendet(7)).toBe(false);
    expect(sessionStorage.getItem('lfh:liste:personen:7')).toBeNull();
    expect(ladeZuletzt('funkrufname')).toEqual([]);
    expect(istAusgeblendet(40)).toBe(false);
    expect(loadStoredQueueZaehler(A)).toBeNull();
    expect(await rohLesen('lifeline-offline', 'ausstehend')).toHaveLength(1);
  });

  it('Sitzungsende behält den Entwurf und räumt den Rest', async () => {
    await geraetBefuellen();

    await geraetRaeumen('sitzungsende');

    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toHaveLength(1);
    expect(await rohLesen('lifeline-offline', 'personErfassungsQuittungen')).toEqual([]);
    expect(await rohLesen('lifeline-ortcache', 'ortsnamen')).toEqual([]);
    expect(liesErfassungsSitzungswert(7, 'person', 'antreff_ort')).toBeUndefined();
    expect(loadGemerkteStelle(7)).toBeNull();
    expect(isStartlisteAusgeblendet(7)).toBe(false);
    expect(sessionStorage.getItem('lfh:liste:personen:7')).toBeNull();
    expect(ladeZuletzt('funkrufname')).toEqual([]);
    expect(istAusgeblendet(40)).toBe(false);
    expect(loadStoredQueueZaehler(A)).toBeNull();
    expect(await rohLesen('lifeline-offline', 'ausstehend')).toHaveLength(1);
  });

  it('ein scheiternder Ort hält die übrigen nicht auf und wirft nicht', async () => {
    await geraetBefuellen();
    const fehler = vi.spyOn(console, 'error').mockImplementation(() => {});
    const leeren = IDBObjectStore.prototype.clear;
    vi.spyOn(IDBObjectStore.prototype, 'clear').mockImplementation(function (this: IDBObjectStore) {
      if (this.name === 'ortsnamen') throw new Error('Kontingent');
      return leeren.call(this);
    });

    await expect(geraetRaeumen('abmelden')).resolves.toBeUndefined();

    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toEqual([]);
    expect(await rohLesen('lifeline-offline', 'personErfassungsQuittungen')).toEqual([]);
    expect(liesErfassungsSitzungswert(7, 'person', 'antreff_ort')).toBeUndefined();
    expect(fehler).toHaveBeenCalled();
  });
});

describe('geraetPlatteRaeumen (LLH-1770)', () => {
  it('räumt Platte und localStorage, lässt sessionStorage und den Speicher des Tabs stehen', async () => {
    await geraetBefuellen();
    merkeInhaltFuerTests(99, { absender: 'Florian 1' } as never);

    await geraetPlatteRaeumen();

    // Platte und localStorage: sofort weg.
    expect(await rohLesen('lifeline-offline', 'personErfassungsQuittungen')).toEqual([]);
    expect(await rohLesen('lifeline-ortcache', 'ortsnamen')).toEqual([]);
    expect(loadGemerkteStelle(7)).toBeNull();
    expect(isStartlisteAusgeblendet(7)).toBe(false);
    expect(ladeZuletzt('funkrufname')).toEqual([]);
    expect(loadStoredQueueZaehler(A)).toBeNull();
    // Tab-Speicher: bleibt bis zur Frist.
    expect(liesErfassungsSitzungswert(7, 'person', 'antreff_ort')).toBe('Sammelstelle Süd');
    expect(sessionStorage.getItem('lfh:liste:personen:7')).toBe('q=Meier');
    expect(istAusgeblendet(40)).toBe(true);
    expect(gemerkterInhalt(99)).toBeDefined();
    // Entwürfe und Queue wie bei jedem Sitzungsende.
    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toHaveLength(1);
    expect(await rohLesen('lifeline-offline', 'ausstehend')).toHaveLength(1);
    inhalteRaeumen();
  });
});

describe('geraetFuerBenutzerRaeumen (LFH-767)', () => {
  it('räumt bei der Anmeldung von B die Entwürfe und Quittungen von A', async () => {
    await entwurfSpeichern(entwurf());
    await quittungAnlegen(A);
    await entwurfSpeichern(entwurf({ id: 'e-b', benutzer_id: B }));

    await geraetFuerBenutzerRaeumen(B);

    const entwuerfe = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
    expect(entwuerfe.map((e) => e.id)).toEqual(['e-b']);
    expect(await rohLesen('lifeline-offline', 'personErfassungsQuittungen')).toEqual([]);
  });

  it('ohne Person bleibt ein junger Entwurf liegen', async () => {
    await entwurfSpeichern(entwurf());

    await geraetFuerBenutzerRaeumen(null);

    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toHaveLength(1);
  });
});

describe('gemerkte Unwetterwarnungen: „gesehen“ bleibt, die Warnungen gehen', () => {
  const GESEHEN = { stufe: 'schwer' as const, gerufenUm: 1, quittiertUm: 2 };
  const merke = (benutzer: number, gesehenAt = Date.now()) => {
    const eintrag = { ...GESEHEN, gesehenAt };
    speichereGedaechtnis(benutzer, 7, {
      'schwer|GEWITTER': {
        ...eintrag,
        ortSeit: '2026-12-25 08:00:00',
        warnungen: [{ ereignis: 'GEWITTER', ende: '2026-12-25T12:00:00Z' }],
      },
    });
    return { voll: ladeGedaechtnis(benutzer, 7), leer: { 'schwer|GEWITTER': eintrag } };
  };

  it('beim Abmelden', async () => {
    const { leer } = merke(A);
    await geraetRaeumen('abmelden');
    expect(ladeGedaechtnis(A, 7)).toEqual(leer);
  });

  it('beim Abmelden geht ganz, was nach sechs Stunden ohnehin wieder riefe', async () => {
    merke(A, Date.now() - 7 * 3_600_000);
    await geraetRaeumen('abmelden');
    expect(localStorage.getItem(`lifeline-unwetter-gemeldet:${A}:7`)).toBeNull();
  });

  it('nicht beim Sitzungsende: Dieselbe Person arbeitet nach der Anmeldung weiter', async () => {
    const { voll } = merke(A);
    await geraetPlatteRaeumen();
    await geraetRaeumen('sitzungsende');
    await geraetFuerBenutzerRaeumen(A);
    expect(ladeGedaechtnis(A, 7)).toEqual(voll);
  });

  it('mit der Anmeldung einer anderen Person', async () => {
    const { leer } = merke(A);
    const { voll } = merke(B);
    await geraetFuerBenutzerRaeumen(B);
    expect(ladeGedaechtnis(A, 7)).toEqual(leer);
    expect(ladeGedaechtnis(B, 7)).toEqual(voll);
  });

  it('ohne angemeldete Person nach 24 Stunden', async () => {
    const { voll } = merke(A);
    merke(B, Date.now() - 25 * 3_600_000);
    await geraetFuerBenutzerRaeumen(null);
    expect(ladeGedaechtnis(A, 7)).toEqual(voll);
    expect(localStorage.getItem(`lifeline-unwetter-gemeldet:${B}:7`)).toBeNull();
  });

  it('nimmt auch eine Ortsmarke von früher mit und wirft unlesbare Einträge weg', async () => {
    const alt = {
      ...GESEHEN,
      gesehenAt: Date.now(),
      warnungen: [{ ereignis: 'GEWITTER', ort: 'marke-7986' }],
    };
    localStorage.setItem(`lifeline-unwetter-gemeldet:${A}:7`, JSON.stringify({ x: alt }));
    localStorage.setItem(`lifeline-unwetter-gemeldet:${A}:8`, '{');
    await geraetRaeumen('abmelden');
    // Mit Buchstaben: Die Ziffern allein stehen am 30.12.2026 auch in `Date.now()` (1798 6…).
    expect(JSON.stringify({ ...localStorage })).not.toContain('marke-7986');
    expect(localStorage.getItem(`lifeline-unwetter-gemeldet:${A}:8`)).toBeNull();
    expect(ladeGedaechtnis(A, 7)).toHaveProperty('x');
  });
});
