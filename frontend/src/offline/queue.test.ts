import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDB } from 'idb';
import type { NeuerEintrag } from '../api/etb';
import {
  abgelehntLaden,
  abgelehntOhneAnhaengeWiederholen,
  abgelehntWiederholen,
  queueAblehnen,
  queueAlleLaden,
  queueEinreihen,
  queueLaden,
  queueLegacyEinreihenFuerTests,
  queueLeerenFuerTests,
  queueNichtZugeordnetAlleVerwerfen,
  queueNichtZugeordnetZaehlen,
  queueZaehlerLaden,
  personErfassungsQuittungenAufraeumen,
  personErfassungsQuittungenLaden,
  personErfassungsQuittungenRaeumen,
  schreibaktionAblehnen,
  schreibaktionAbgelehntVerwerfen,
  schreibaktionAbgelehntWiederholen,
  schreibaktionEinreihen,
  schreibaktionenAbgelehntLaden,
  schreibaktionenLaden,
  schreibaktionPersonAbschliessen,
  queueDbZuruecksetzenFuerTests,
  queueAltbestandUebernehmen,
  rebindQueueKonten,
} from './queue';
import type { Person } from '../api/types';
import { rohLesen } from '../test/rohIdb';
import { setzeUebergangsKennung } from '../auth/identitaet';

const BENUTZER_A = 11;
const BENUTZER_B = 22;
const eintrag: NeuerEintrag = { typ: 'meldung', inhalt: 'x' };

beforeEach(async () => {
  await queueLeerenFuerTests();
});

describe('benutzergebundene Offline-Queue (LFH-334)', () => {
  it('mintet eine fehlende client_id, überschreibt eine vorgegebene aber nicht', async () => {
    await queueEinreihen(BENUTZER_A, 7, eintrag);
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'vorgegeben-1' });

    const [gemintet, vorgegeben] = await queueLaden(BENUTZER_A, 7);
    expect(gemintet.eintrag.client_id).toBeTruthy();
    expect(vorgegeben.eintrag.client_id).toBe('vorgegeben-1');
  });

  it('filtert Pending, Zähler und globalen Flush strikt nach Benutzer und Einsatz', async () => {
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'a-7' });
    await queueEinreihen(BENUTZER_A, 8, { ...eintrag, client_id: 'a-8' });
    await queueEinreihen(BENUTZER_B, 7, { ...eintrag, client_id: 'b-7' });
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'Muster', status: 'vermisst', client_id: 'person-a' },
    });

    expect((await queueLaden(BENUTZER_A, 7)).map((wert) => wert.eintrag.client_id)).toEqual([
      'a-7',
    ]);
    expect((await queueAlleLaden(BENUTZER_A)).map((wert) => wert.eintrag.client_id)).toEqual([
      'a-7',
      'a-8',
    ]);
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toEqual({
      ausstehend: 2,
      abgelehnt: 0,
      nicht_zugeordnet: 0,
    });
    expect(await queueZaehlerLaden(BENUTZER_B, 7)).toEqual({
      ausstehend: 1,
      abgelehnt: 0,
      nicht_zugeordnet: 0,
    });
  });

  it('verschiebt ETB-Ablehnungen atomar und lässt nur den Eigentümer wiederholen', async () => {
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'etb-a' });
    const [pending] = await queueLaden(BENUTZER_A, 7);

    expect(await queueAblehnen(BENUTZER_B, pending, 'Fremd')).toBe(false);
    expect(await queueAblehnen(BENUTZER_A, pending, 'Keine Berechtigung')).toBe(true);
    expect(await queueLaden(BENUTZER_A, 7)).toHaveLength(0);
    const [abgelehnt] = await abgelehntLaden(BENUTZER_A, 7);
    expect(abgelehnt).toMatchObject({
      benutzer_id: BENUTZER_A,
      grund: 'Keine Berechtigung',
      eintrag: { client_id: 'etb-a' },
    });

    expect(await abgelehntWiederholen(BENUTZER_B, abgelehnt.id!)).toBe(false);
    expect(await abgelehntWiederholen(BENUTZER_A, abgelehnt.id!)).toBe(true);
    expect(await abgelehntLaden(BENUTZER_A, 7)).toHaveLength(0);
    expect(await queueLaden(BENUTZER_A, 7)).toHaveLength(1);
  });

  it('legt einen abgelehnten ETB-Eintrag ohne Anhänge, sonst unverändert zurück (LFH-746)', async () => {
    await queueEinreihen(BENUTZER_A, 7, {
      typ: 'meldung',
      inhalt: 'Lagefoto Brücke',
      von: 'Florian 1',
      erfasst_lokal_at: '2026-09-30T08:15:00.000Z',
      client_id: 'etb-mit-foto',
      anhang_ids: [41, 42],
    });
    const [pending] = await queueLaden(BENUTZER_A, 7);
    await queueAblehnen(BENUTZER_A, pending, 'Anhang unbekannt oder nicht mehr vorhanden');
    const [abgelehnt] = await abgelehntLaden(BENUTZER_A, 7);

    expect(await abgelehntOhneAnhaengeWiederholen(BENUTZER_B, abgelehnt.id!)).toBe(false);
    expect(await abgelehntLaden(BENUTZER_A, 7)).toHaveLength(1);

    expect(await abgelehntOhneAnhaengeWiederholen(BENUTZER_A, abgelehnt.id!)).toBe(true);
    expect(await abgelehntLaden(BENUTZER_A, 7)).toHaveLength(0);
    const [zurueck] = await queueLaden(BENUTZER_A, 7);
    // Dieselbe client_id: die 400 hat nichts committet, ein Replay gibt es nicht.
    expect(zurueck.eintrag).toEqual({
      typ: 'meldung',
      inhalt: 'Lagefoto Brücke',
      von: 'Florian 1',
      erfasst_lokal_at: '2026-09-30T08:15:00.000Z',
      client_id: 'etb-mit-foto',
    });
    expect(zurueck.erstellt_at).toBe(pending.erstellt_at);
  });

  it('unterstützt Wiederholen und bewusstes Verwerfen abgelehnter Fachaktionen', async () => {
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { client_id: 'person-2' },
    });
    let [aktion] = await schreibaktionenLaden(BENUTZER_A, 7);
    expect(await schreibaktionAblehnen(BENUTZER_A, aktion, 'Status unzulässig')).toBe(true);
    let [abgelehnt] = await schreibaktionenAbgelehntLaden(BENUTZER_A, 7);
    expect(await schreibaktionAbgelehntWiederholen(BENUTZER_B, abgelehnt.id!)).toBe(false);
    expect(await schreibaktionAbgelehntWiederholen(BENUTZER_A, abgelehnt.id!)).toBe(true);

    [aktion] = await schreibaktionenLaden(BENUTZER_A, 7);
    await schreibaktionAblehnen(BENUTZER_A, aktion, 'Noch immer unzulässig');
    [abgelehnt] = await schreibaktionenAbgelehntLaden(BENUTZER_A, 7);
    expect(await schreibaktionAbgelehntVerwerfen(BENUTZER_B, abgelehnt.id!)).toBe(false);
    expect(await schreibaktionAbgelehntVerwerfen(BENUTZER_A, abgelehnt.id!)).toBe(true);
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toEqual({
      ausstehend: 0,
      abgelehnt: 0,
      nicht_zugeordnet: 0,
    });
  });

  it('sendet Legacy-Zeilen nie und gibt davon nur einen globalen anonymen Zähler preis', async () => {
    await queueLegacyEinreihenFuerTests(7, {
      ...eintrag,
      inhalt: 'streng vertraulicher Legacy-Inhalt',
      client_id: 'legacy',
    });
    await queueEinreihen(BENUTZER_B, 7, { ...eintrag, client_id: 'fremd' });

    expect(await queueAlleLaden(BENUTZER_A)).toEqual([]);
    expect(await queueNichtZugeordnetZaehlen()).toBe(1);
    expect(await queueZaehlerLaden(BENUTZER_A, 7)).toEqual({
      ausstehend: 0,
      abgelehnt: 0,
      nicht_zugeordnet: 1,
    });
    // Auch ein anderer Einsatz sieht nur denselben globalen Warnzähler. Damit
    // verrät die Quarantäne nicht, welchem Einsatz die Alt-Daten zugeordnet waren.
    expect((await queueZaehlerLaden(BENUTZER_A, 999)).nicht_zugeordnet).toBe(1);
    expect(await queueLaden(BENUTZER_A, 7)).toEqual([]);
    expect(await queueLaden(BENUTZER_B, 7)).toHaveLength(1);
  });

  it('verwirft Legacy-Zeilen nur gesammelt und lässt attribuierte Daten unangetastet', async () => {
    await queueLegacyEinreihenFuerTests(7, { ...eintrag, client_id: 'legacy-discard' });
    await queueEinreihen(BENUTZER_B, 7, { ...eintrag, client_id: 'bleibt-erhalten' });

    expect(await queueNichtZugeordnetAlleVerwerfen()).toBe(1);
    expect(await queueNichtZugeordnetAlleVerwerfen()).toBe(0);
    expect(await queueNichtZugeordnetZaehlen()).toBe(0);
    expect((await queueLaden(BENUTZER_B, 7))[0].eintrag.client_id).toBe('bleibt-erhalten');
  });
});

describe('Queue-Zähler ohne Payload (LFH-939, design.md D5)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Eine Altzeile ohne `benutzer_id` direkt in einen Store legen (vor v4). */
  async function altzeile(store: string) {
    const d = await openDB('lifeline-offline');
    try {
      await d.add(store, { einsatz_id: 7, erstellt_at: '2026-01-01T00:00:00Z' });
    } finally {
      d.close();
    }
  }

  // Seit LLH-2205 liest die Zählung die Zeilen (Speicherkennung ohne Index); heraus geht nur die Zahl.
  it('zählt Altzeilen über alle vier Stores und gibt nur Zahlen heraus', async () => {
    await queueEinreihen(BENUTZER_A, 7, eintrag);
    await schreibaktionEinreihen(BENUTZER_B, 7, {
      art: 'person',
      daten: { name: 'Muster', status: 'vermisst', client_id: 'p-1' },
    });
    await queueLegacyEinreihenFuerTests(7, eintrag);
    await altzeile('abgelehnt');
    await altzeile('schreibaktionen');
    await altzeile('schreibaktionenAbgelehnt');
    await altzeile('schreibaktionenAbgelehnt');
    expect(await queueZaehlerLaden(BENUTZER_A)).toEqual({
      ausstehend: 1,
      abgelehnt: 0,
      nicht_zugeordnet: 5,
    });
  });
});

describe('Personen-Erfassungsquittungen räumen (LFH-767)', () => {
  async function quittungAnlegen(benutzerId: number, clientId: string): Promise<void> {
    await schreibaktionEinreihen(benutzerId, 7, {
      art: 'person',
      daten: { name: 'Muster', status: 'erfasst', client_id: clientId },
    });
    const offen = await schreibaktionenLaden(benutzerId, 7);
    const zeile = offen.find(
      (z) => z.aktion.art === 'person' && z.aktion.daten.client_id === clientId,
    )!;
    const person = { id: 1, name: 'Muster', status: 'erfasst' } as unknown as Person;
    expect(await schreibaktionPersonAbschliessen(benutzerId, zeile, person)).not.toBeNull();
  }

  it('leert die Quittungen auf der Platte und lässt die Queue unberührt', async () => {
    await quittungAnlegen(BENUTZER_A, 'q-a');
    await quittungAnlegen(BENUTZER_B, 'q-b');
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'etb-a' });
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'Noch offen', status: 'vermisst', client_id: 'offen-a' },
    });
    await queueAblehnen(BENUTZER_A, (await queueLaden(BENUTZER_A, 7))[0], 'abgelehnt');
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'etb-a-2' });

    await personErfassungsQuittungenRaeumen();

    expect(await rohLesen('lifeline-offline', 'personErfassungsQuittungen')).toEqual([]);
    expect(await rohLesen('lifeline-offline', 'ausstehend')).toHaveLength(1);
    expect(await rohLesen('lifeline-offline', 'abgelehnt')).toHaveLength(1);
    expect(await rohLesen('lifeline-offline', 'schreibaktionen')).toHaveLength(1);
  });

  it('räumt mit bestätigter Person fremde Quittungen, ohne Person nur die über 24 h', async () => {
    await quittungAnlegen(BENUTZER_A, 'q-a');
    await quittungAnlegen(BENUTZER_B, 'q-b');
    const tag = 24 * 60 * 60 * 1000;

    await personErfassungsQuittungenAufraeumen(null, Date.now() + tag - 60_000);
    expect(await rohLesen('lifeline-offline', 'personErfassungsQuittungen')).toHaveLength(2);

    await personErfassungsQuittungenAufraeumen(BENUTZER_A, Date.now());
    const rest = (await rohLesen('lifeline-offline', 'personErfassungsQuittungen')) as {
      benutzer_id: number;
    }[];
    expect(rest.map((q) => q.benutzer_id)).toEqual([BENUTZER_A]);

    await personErfassungsQuittungenAufraeumen(null, Date.now() + tag + 60_000);
    expect(await rohLesen('lifeline-offline', 'personErfassungsQuittungen')).toEqual([]);
  });
});

describe('Erfassungsquittung nur mit Kennungen (LFH-941, design.md D6)', () => {
  const person = {
    id: 41,
    registrier_nr: 12,
    name: 'Muster',
    vorname: 'Erika',
    status: 'betroffen',
    aktuelle_sichtung: 'SK1',
  } as unknown as Person;

  it('legt nach dem Abgleich weder Namen noch Sichtung ab', async () => {
    await schreibaktionEinreihen(BENUTZER_A, 7, {
      art: 'person',
      daten: { name: 'Muster', status: 'erfasst', client_id: 'p-41' },
    });
    const [zeile] = await schreibaktionenLaden(BENUTZER_A, 7);
    // Der Aufrufer bekommt die volle Person weiter im Speicher (Signal an die Seite).
    expect(await schreibaktionPersonAbschliessen(BENUTZER_A, zeile, person)).toMatchObject({
      person_id: 41,
      registrier_nr: 12,
    });
    const [roh] = (await rohLesen('lifeline-offline', 'personErfassungsQuittungen')) as Record<
      string,
      unknown
    >[];
    expect(roh).toEqual({
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      client_id: 'p-41',
      person_id: 41,
      registrier_nr: 12,
      sicht: 'erfasst',
      erstellt_at: expect.any(String),
    });
    expect(JSON.stringify(roh)).not.toContain('Muster');
    expect(JSON.stringify(roh)).not.toContain('SK1');
  });

  it('kürzt eine Bestandsquittung mit voller Person beim Öffnen, ohne Versionssprung', async () => {
    queueDbZuruecksetzenFuerTests();
    await new Promise<void>((fertig, fehler) => {
      const loeschen = indexedDB.deleteDatabase('lifeline-offline');
      loeschen.onsuccess = () => fertig();
      loeschen.onerror = () => fehler(loeschen.error);
    });
    // Das Schema von v5, wie es auf einem Gerät der Vorversion liegt.
    const alt = await openDB('lifeline-offline', 5, {
      upgrade(d) {
        for (const name of [
          'ausstehend',
          'abgelehnt',
          'schreibaktionen',
          'schreibaktionenAbgelehnt',
        ]) {
          const store = d.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
          store.createIndex('by-einsatz', 'einsatz_id');
          store.createIndex('by-benutzer', 'benutzer_id');
          store.createIndex('by-benutzer-einsatz', ['benutzer_id', 'einsatz_id']);
        }
        const quittungen = d.createObjectStore('personErfassungsQuittungen', {
          keyPath: ['benutzer_id', 'einsatz_id', 'client_id'],
        });
        quittungen.createIndex('by-benutzer', 'benutzer_id');
        quittungen.createIndex('by-benutzer-einsatz', ['benutzer_id', 'einsatz_id']);
      },
    });
    await alt.put('personErfassungsQuittungen', {
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      client_id: 'alt-41',
      person,
      sicht: 'betroffen',
      erstellt_at: '2026-10-05T10:00:00.000Z',
    });
    alt.close();

    const gekuerzt = {
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      client_id: 'alt-41',
      person_id: 41,
      registrier_nr: 12,
      sicht: 'betroffen',
      erstellt_at: '2026-10-05T10:00:00.000Z',
    };
    expect(await personErfassungsQuittungenLaden(BENUTZER_A, 7)).toEqual([gekuerzt]);
    const roh = await openDB('lifeline-offline');
    expect(roh.version).toBe(5);
    expect(await roh.getAll('personErfassungsQuittungen')).toEqual([gekuerzt]);
    roh.close();
  });

  it('liefert auch eine später von einem alten Tab geschriebene Quittung nur mit Kennungen', async () => {
    await queueLeerenFuerTests();
    const roh = await openDB('lifeline-offline');
    await roh.put('personErfassungsQuittungen', {
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      client_id: 'alt-42',
      person,
      sicht: 'erfasst',
      erstellt_at: '2026-10-05T10:00:00.000Z',
    });
    roh.close();
    const [q] = await personErfassungsQuittungenLaden(BENUTZER_A, 7);
    expect(q).toMatchObject({ person_id: 41, registrier_nr: 12 });
    expect(q).not.toHaveProperty('person');
  });

  it('gibt die DB frei, wenn ein neueres Bundle hochstufen will', async () => {
    await queueNichtZugeordnetZaehlen();
    const neu = await Promise.race([
      openDB('lifeline-offline', 6),
      new Promise<'blockiert'>((fertig) => setTimeout(() => fertig('blockiert'), 500)),
    ]);
    expect(neu).not.toBe('blockiert');
    if (neu !== 'blockiert') neu.close();
    queueDbZuruecksetzenFuerTests();
    await new Promise<void>((fertig) => {
      const loeschen = indexedDB.deleteDatabase('lifeline-offline');
      loeschen.onsuccess = () => fertig();
      loeschen.onblocked = () => fertig();
    });
  });
});

describe('Abgelehnte Einträge befristet (LFH-1093)', () => {
  const TAG_MS = 24 * 60 * 60 * 1000;
  const vor = (tage: number) => new Date(Date.now() - tage * TAG_MS).toISOString();

  it('räumt beim Öffnen Ablehnungen älter als 30 Tage, ausstehende jeden Alters bleiben', async () => {
    await queueLeerenFuerTests();
    const roh = await openDB('lifeline-offline');
    const person = {
      art: 'person',
      daten: { name: 'Muster', status: 'erfasst', client_id: 'p-alt' },
    };
    await roh.add('abgelehnt', {
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      eintrag: { ...eintrag, client_id: 'etb-alt' },
      erstellt_at: vor(40),
      grund: 'x',
      abgelehnt_at: vor(31),
    });
    await roh.add('abgelehnt', {
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      eintrag: { ...eintrag, client_id: 'etb-jung' },
      // Lange ausstehend, aber erst kürzlich abgelehnt: zählt ab der Ablehnung.
      erstellt_at: vor(60),
      grund: 'x',
      abgelehnt_at: vor(29),
    });
    await roh.add('schreibaktionenAbgelehnt', {
      benutzer_id: BENUTZER_B,
      einsatz_id: 8,
      aktion: person,
      erstellt_at: vor(32),
      grund: 'x',
      abgelehnt_at: vor(31),
    });
    // Altbestand vor v4 ohne Benutzerbindung fällt ebenso unter die Frist.
    await roh.add('schreibaktionenAbgelehnt', {
      einsatz_id: 8,
      aktion: person,
      erstellt_at: vor(50),
      grund: 'x',
      abgelehnt_at: vor(45),
    });
    await roh.add('schreibaktionenAbgelehnt', {
      benutzer_id: BENUTZER_B,
      einsatz_id: 8,
      aktion: { ...person, daten: { ...person.daten, client_id: 'p-jung' } },
      erstellt_at: vor(2),
      grund: 'x',
      abgelehnt_at: vor(1),
    });
    await roh.add('ausstehend', {
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      eintrag: { ...eintrag, client_id: 'etb-offen' },
      erstellt_at: vor(90),
    });
    await roh.add('schreibaktionen', {
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      aktion: { art: 'meldung', daten: { inhalt: 'offen' } },
      erstellt_at: vor(90),
    });
    roh.close();

    queueDbZuruecksetzenFuerTests();
    await queueNichtZugeordnetZaehlen();

    const clientIds = (zeilen: unknown[]) =>
      zeilen.map((z) => {
        const zeile = z as {
          eintrag?: { client_id?: string };
          aktion?: { daten: { client_id?: string; inhalt?: string } };
        };
        return (
          zeile.eintrag?.client_id ?? zeile.aktion?.daten.client_id ?? zeile.aktion?.daten.inhalt
        );
      });
    expect(clientIds(await rohLesen('lifeline-offline', 'abgelehnt'))).toEqual(['etb-jung']);
    expect(clientIds(await rohLesen('lifeline-offline', 'schreibaktionenAbgelehnt'))).toEqual([
      'p-jung',
    ]);
    expect(clientIds(await rohLesen('lifeline-offline', 'ausstehend'))).toEqual(['etb-offen']);
    expect(clientIds(await rohLesen('lifeline-offline', 'schreibaktionen'))).toEqual(['offen']);
  });

  it('meldet eine Queue-Änderung nur, wenn etwas geräumt wurde', async () => {
    await queueLeerenFuerTests();
    const roh = await openDB('lifeline-offline');
    await roh.add('abgelehnt', {
      benutzer_id: BENUTZER_A,
      einsatz_id: 7,
      eintrag,
      erstellt_at: vor(40),
      grund: 'x',
      abgelehnt_at: vor(31),
    });
    roh.close();
    const gehoert = vi.fn();
    window.addEventListener('lfh:offline-queue-geaendert', gehoert);
    try {
      queueDbZuruecksetzenFuerTests();
      await queueNichtZugeordnetZaehlen();
      expect(gehoert).toHaveBeenCalledTimes(1);
      queueDbZuruecksetzenFuerTests();
      await queueNichtZugeordnetZaehlen();
      expect(gehoert).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('lfh:offline-queue-geaendert', gehoert);
    }
  });
});

describe('Warteschlange an die Instanz gebunden (LLH-2205)', () => {
  const K1 = 'instanz-1';
  const K2 = 'instanz-2';
  const person = (client_id: string) =>
    ({ art: 'person', daten: { name: 'Muster', status: 'vermisst', client_id } }) as const;

  it('liefert nur Zeilen der eigenen Kennung; fremde zählen als „nicht zugeordnet“', async () => {
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'eigen' }, K1);
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'fremd' }, K2);
    await schreibaktionEinreihen(BENUTZER_A, 7, person('p-fremd'), K2);

    expect((await queueLaden(BENUTZER_A, 7, K1)).map((z) => z.eintrag.client_id)).toEqual([
      'eigen',
    ]);
    expect(await queueAlleLaden(BENUTZER_A, K1)).toHaveLength(1);
    expect(await schreibaktionenLaden(BENUTZER_A, undefined, K1)).toEqual([]);
    expect(await queueZaehlerLaden(BENUTZER_A, undefined, K1)).toEqual({
      ausstehend: 1,
      abgelehnt: 0,
      nicht_zugeordnet: 2,
    });
    // Ohne bekannte Kennung zählt nur der Altbestand vor v4.
    expect(await queueNichtZugeordnetZaehlen()).toBe(0);
  });

  it('„verwerfen“ löscht die Zeilen fremder Kennung, die eigenen bleiben', async () => {
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'eigen' }, K1);
    await schreibaktionEinreihen(BENUTZER_A, 7, person('p-fremd'), K2);
    await queueLegacyEinreihenFuerTests(7, eintrag);

    expect(await queueNichtZugeordnetAlleVerwerfen(K1)).toBe(2);
    expect(await schreibaktionenLaden(BENUTZER_A, undefined, K2)).toEqual([]);
    expect(await queueLaden(BENUTZER_A, 7, K1)).toHaveLength(1);
  });

  it('übernimmt Zeilen ohne Kennung (vor dem Update) einmalig für ihren Benutzer', async () => {
    // Ein alter Tab ohne Update schreibt ohne Feld weiter; derselbe Weg wie der Bestand.
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'alt-a' });
    await schreibaktionEinreihen(BENUTZER_A, 7, person('p-alt-a'));
    await queueEinreihen(BENUTZER_B, 7, { ...eintrag, client_id: 'alt-b' });
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'fremd' }, K2);

    expect(await queueLaden(BENUTZER_A, 7, K1)).toEqual([]);
    expect(await queueZaehlerLaden(BENUTZER_A, undefined, K1)).toMatchObject({
      ausstehend: 0,
      nicht_zugeordnet: 1,
    });

    expect(await queueAltbestandUebernehmen(BENUTZER_A, K1)).toBe(2);

    expect((await queueLaden(BENUTZER_A, 7, K1)).map((z) => z.eintrag.client_id)).toEqual([
      'alt-a',
    ]);
    expect(await schreibaktionenLaden(BENUTZER_A, 7, K1)).toHaveLength(1);
    // Fremde Benutzer und fremde Kennungen bleiben, wie sie sind.
    expect(await queueLaden(BENUTZER_B, 7)).toHaveLength(1);
    expect(await queueLaden(BENUTZER_A, 7, K2)).toHaveLength(1);
    expect(await queueAltbestandUebernehmen(BENUTZER_A, K1)).toBe(0);
  });

  describe('Speicherkennung je Konto (LLH-2378)', () => {
    /** Instanzweite Kennung von vor LLH-2378; K1/K2 stehen hier für Konten-Kennungen. */
    const INSTANZWEIT = 'instanzweit-alt';
    afterEach(() => setzeUebergangsKennung(undefined));

    it('ein neues Konto mit wiedervergebener ID übernimmt keine Vormerkung des gelöschten', async () => {
      setzeUebergangsKennung(INSTANZWEIT);
      // K1: das gelöschte Konto, K2: das neue mit derselben ID.
      await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'geloescht' }, K1);

      expect(await queueAltbestandUebernehmen(BENUTZER_A, K2)).toBe(0);
      expect(await queueLaden(BENUTZER_A, 7, K2)).toEqual([]);
      expect(await queueNichtZugeordnetZaehlen(K2)).toBe(1);
      expect((await queueLaden(BENUTZER_A, 7, K1)).map((z) => z.eintrag.client_id)).toEqual([
        'geloescht',
      ]);
    });

    it('übernimmt Zeilen unter der instanzweiten Kennung von vor dem Update', async () => {
      setzeUebergangsKennung(INSTANZWEIT);
      await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'vor-update' }, INSTANZWEIT);
      await queueEinreihen(BENUTZER_B, 7, { ...eintrag, client_id: 'anderer' }, INSTANZWEIT);
      // Bis zur Übernahme wartet die Zeile, statt als „nicht zugeordnet“ zu zählen.
      expect(await queueNichtZugeordnetZaehlen(K1)).toBe(0);

      expect(await queueAltbestandUebernehmen(BENUTZER_A, K1)).toBe(1);

      expect((await queueLaden(BENUTZER_A, 7, K1)).map((z) => z.eintrag.client_id)).toEqual([
        'vor-update',
      ]);
      expect(await queueLaden(BENUTZER_B, 7, INSTANZWEIT)).toHaveLength(1);
      expect(await queueAltbestandUebernehmen(BENUTZER_A, K1)).toBe(0);
    });

    it('übernimmt keine Zeile unter der instanzweiten Kennung, die vor dem Konto entstand', async () => {
      setzeUebergangsKennung(INSTANZWEIT);
      // Das gelöschte Konto merkte vor dem Update vor; das neue gleicher ID entstand danach.
      await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'geloescht' }, INSTANZWEIT);
      await schreibaktionEinreihen(BENUTZER_A, 7, person('geloescht-p'));

      expect(
        await queueAltbestandUebernehmen(BENUTZER_A, K2, {
          kontoErstelltAt: '2999-01-01 00:00:00',
        }),
      ).toBe(0);
      expect(await queueLaden(BENUTZER_A, 7, K2)).toEqual([]);
      expect(await schreibaktionenLaden(BENUTZER_A, 7, K2)).toEqual([]);

      // Ein Konto, das vor den Zeilen angelegt wurde, übernimmt sie wie bisher.
      expect(
        await queueAltbestandUebernehmen(BENUTZER_A, K1, {
          kontoErstelltAt: '2000-01-01 00:00:00',
        }),
      ).toBe(2);
    });

    it('ohne bekannte Übergangskennung bleibt die instanzweite eine fremde Kennung', async () => {
      await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'vor-update' }, INSTANZWEIT);
      expect(await queueAltbestandUebernehmen(BENUTZER_A, K1)).toBe(0);
    });
  });

  it('Ablehnen und Wiederholen behalten die Kennung', async () => {
    await queueEinreihen(BENUTZER_A, 7, { ...eintrag, client_id: 'e' }, K1);
    await schreibaktionEinreihen(BENUTZER_A, 7, person('p'), K1);
    const [etb] = await queueLaden(BENUTZER_A, 7, K1);
    const [aktion] = await schreibaktionenLaden(BENUTZER_A, 7, K1);
    await queueAblehnen(BENUTZER_A, etb, 'nein');
    await schreibaktionAblehnen(BENUTZER_A, aktion, 'nein');

    const [abgelehnt] = await abgelehntLaden(BENUTZER_A, 7, K1);
    const [aktionAbgelehnt] = await schreibaktionenAbgelehntLaden(BENUTZER_A, 7, K1);
    expect(await abgelehntLaden(BENUTZER_A, 7, K2)).toEqual([]);
    await abgelehntWiederholen(BENUTZER_A, abgelehnt.id!);
    await schreibaktionAbgelehntWiederholen(BENUTZER_A, aktionAbgelehnt.id!);

    expect(await queueLaden(BENUTZER_A, 7, K1)).toHaveLength(1);
    expect(await schreibaktionenLaden(BENUTZER_A, 7, K1)).toHaveLength(1);
  });

  it('liefert Erfassungsquittungen fremder Instanz nicht', async () => {
    await schreibaktionEinreihen(BENUTZER_A, 7, person('p-k2'), K2);
    const [zeile] = await schreibaktionenLaden(BENUTZER_A, 7, K2);
    await schreibaktionPersonAbschliessen(BENUTZER_A, zeile, {
      id: 5,
      registrier_nr: 12,
    } as Person);

    expect(await personErfassungsQuittungenLaden(BENUTZER_A, 7, K1)).toEqual([]);
    expect(await personErfassungsQuittungenLaden(BENUTZER_A, 7, K2)).toHaveLength(1);
  });

  it('eine frühere Kopplung übernimmt nur Zeilen gleicher Kennung und Altbestand', async () => {
    await schreibaktionEinreihen(BENUTZER_A, 7, person('gleich'), K1);
    await schreibaktionEinreihen(BENUTZER_A, 7, person('alt'));
    await schreibaktionEinreihen(BENUTZER_A, 7, person('fremd'), K2);

    expect(
      await rebindQueueKonten([{ benutzer_id: BENUTZER_A, instanz: K1 }], BENUTZER_B, K1),
    ).toBe(2);

    expect(
      (await schreibaktionenLaden(BENUTZER_B, 7, K1)).map((z) =>
        z.aktion.art === 'person' ? z.aktion.daten.client_id : null,
      ),
    ).toEqual(['gleich', 'alt']);
    expect(await schreibaktionenLaden(BENUTZER_A, 7, K2)).toHaveLength(1);
  });
});
