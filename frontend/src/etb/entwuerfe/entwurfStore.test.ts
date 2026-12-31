import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EtbEntwurf } from './entwurfModell';
import {
  aktivSchluessel,
  entwuerfeAltbestandUebernehmen,
  entwuerfeAufraeumen,
  entwuerfeLaden,
  entwuerfeLeerenFuerTests,
  entwuerfeRaeumen,
  entwurfEntfernen,
  entwurfSpeichern,
  patchZustand,
} from './entwurfStore';
import { rohLesen } from '../../test/rohIdb';
import { setzeSpeicherKennung, setzeUebergangsKennung } from '../../auth/identitaet';

const A = 11;
const B = 22;

function entwurf(over: Partial<EtbEntwurf> = {}): EtbEntwurf {
  return {
    id: 'a',
    benutzer_id: A,
    einsatz_id: 7,
    inhalt: 'X',
    typ: 'meldung',
    erstellt_at: '2026-06-22T10:00:00.000Z',
    geaendert_at: '2026-06-22T10:00:00.000Z',
    ...over,
  };
}

beforeEach(async () => {
  await entwuerfeLeerenFuerTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/**
 * Das Neuladen bricht eine noch offene IndexedDB-Transaktion ab (LFH-521). Nachgestellt wird
 * genau das: der Schreibauftrag ist erteilt, die Transaktion kommt aber nie zum Abschluss.
 * Danach steht die Seite neu auf — hier der nächste `entwuerfeLaden` nach `mockRestore`.
 */
function schreibenBrichtAb() {
  const put = IDBObjectStore.prototype.put;
  const loeschen = IDBObjectStore.prototype.delete;
  const abbrechen = (store: IDBObjectStore) => store.transaction.abort();
  return [
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['put']>
    ) {
      const anfrage = put.apply(this, args);
      abbrechen(this);
      return anfrage;
    }),
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore['delete']>
    ) {
      const anfrage = loeschen.apply(this, args);
      abbrechen(this);
      return anfrage;
    }),
  ];
}

function neuStarten(spione: { mockRestore: () => void }[]) {
  for (const s of spione) s.mockRestore();
}

describe('entwurfStore', () => {
  it('speichert und lädt Entwürfe gescopet pro Einsatz, sortiert nach erstellt_at', async () => {
    await entwurfSpeichern(entwurf({ id: 'b', erstellt_at: '2026-06-22T11:00:00.000Z' }));
    await entwurfSpeichern(entwurf({ id: 'a', erstellt_at: '2026-06-22T10:00:00.000Z' }));
    await entwurfSpeichern(entwurf({ id: 'c', einsatz_id: 99 }));

    const liste = await entwuerfeLaden(A, 7);
    expect(liste.map((e) => e.id)).toEqual(['a', 'b']); // c gehört zu Einsatz 99
  });

  it('put aktualisiert einen bestehenden Entwurf (gleiche id)', async () => {
    await entwurfSpeichern(entwurf({ id: 'a', inhalt: 'alt' }));
    await entwurfSpeichern(entwurf({ id: 'a', inhalt: 'neu' }));
    const liste = await entwuerfeLaden(A, 7);
    expect(liste).toHaveLength(1);
    expect(liste[0].inhalt).toBe('neu');
  });

  it('entfernt einen Entwurf', async () => {
    await entwurfSpeichern(entwurf({ id: 'a' }));
    await entwurfEntfernen(entwurf({ id: 'a' }));
    expect(await entwuerfeLaden(A, 7)).toHaveLength(0);
  });

  describe('LFH-521: ausstehende Speicherung beim Neuladen', () => {
    it('ein Entwurf, dessen Transaktion abbricht, steht nach dem Neuladen wieder da', async () => {
      const spione = schreibenBrichtAb();
      await entwurfSpeichern(entwurf({ id: 'a', inhalt: 'Angefangen' })).catch(() => {});
      neuStarten(spione);

      const liste = await entwuerfeLaden(A, 7);
      expect(liste.map((e) => e.inhalt)).toEqual(['Angefangen']);
    });

    it('die letzte Fassung gewinnt, auch wenn nur die erste die Platte erreicht hat', async () => {
      await entwurfSpeichern(entwurf({ id: 'a', inhalt: 'Ang' }));
      const spione = schreibenBrichtAb();
      await entwurfSpeichern(
        entwurf({ id: 'a', inhalt: 'Angefangen', geaendert_at: '2026-06-22T10:00:05.000Z' }),
      ).catch(() => {});
      neuStarten(spione);

      expect((await entwuerfeLaden(A, 7)).map((e) => e.inhalt)).toEqual(['Angefangen']);
    });

    it('die Persistenzgrenze liegt am Aufruf: schon vor dem ersten await ist der Entwurf gesichert', async () => {
      const spione = schreibenBrichtAb();
      // Kein await: die Seite lädt neu, noch bevor die IndexedDB auch nur geöffnet ist.
      const laufend = entwurfSpeichern(entwurf({ id: 'a', inhalt: 'Sofort' }));
      const vorlauf = { ...localStorage };
      await laufend.catch(() => {});
      neuStarten(spione);
      localStorage.clear();
      for (const [k, v] of Object.entries(vorlauf)) localStorage.setItem(k, v);

      expect((await entwuerfeLaden(A, 7)).map((e) => e.inhalt)).toEqual(['Sofort']);
    });

    it('ein früher Abschluss streicht keinen jüngeren Auftrag desselben Entwurfs', async () => {
      // Zwei Tastenanschläge kurz hintereinander: der erste Schreibvorgang gelingt, der zweite
      // wird vom Neuladen abgebrochen. Die Quittung des ersten darf den Vorlauf des zweiten
      // nicht streichen.
      const put = IDBObjectStore.prototype.put;
      let aufruf = 0;
      const spion = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
        this: IDBObjectStore,
        ...args: Parameters<IDBObjectStore['put']>
      ) {
        const anfrage = put.apply(this, args);
        if (++aufruf === 2) this.transaction.abort();
        return anfrage;
      });
      const erster = entwurfSpeichern(entwurf({ id: 'a', inhalt: 'Ang' }));
      // Der Handler hängt sofort: der zweite Schreibvorgang scheitert, bevor der erste endet.
      const zweiter = entwurfSpeichern(
        entwurf({ id: 'a', inhalt: 'Angefangen', geaendert_at: '2026-06-22T10:00:05.000Z' }),
      ).catch(() => {});
      await erster;
      await zweiter;
      spion.mockRestore();

      expect((await entwuerfeLaden(A, 7)).map((e) => e.inhalt)).toEqual(['Angefangen']);
    });

    it('ein Entfernen, dessen Transaktion abbricht, holt den Entwurf nicht zurück', async () => {
      await entwurfSpeichern(entwurf({ id: 'a' }));
      const spione = schreibenBrichtAb();
      await entwurfEntfernen(entwurf({ id: 'a' })).catch(() => {});
      neuStarten(spione);

      expect(await entwuerfeLaden(A, 7)).toHaveLength(0);
    });

    it('nach dem Nachtragen liegt der Entwurf auf der Platte, nicht mehr nur im Vorlauf', async () => {
      const spione = schreibenBrichtAb();
      await entwurfSpeichern(entwurf({ id: 'a', inhalt: 'Angefangen' })).catch(() => {});
      neuStarten(spione);
      await entwuerfeLaden(A, 7);

      // Ohne Vorlauf (anderes Gerät, geleerter Browserspeicher) bleibt er trotzdem.
      localStorage.clear();
      expect((await entwuerfeLaden(A, 7)).map((e) => e.inhalt)).toEqual(['Angefangen']);
    });

    it('ein gelungenes Speichern hinterlässt keinen Vorlauf', async () => {
      await entwurfSpeichern(entwurf({ id: 'a' }));
      expect(localStorage.length).toBe(0);
    });

    it('ein gelungenes Entfernen hinterlässt keinen Vorlauf', async () => {
      await entwurfEntfernen(entwurf({ id: 'a' }));
      expect(localStorage.length).toBe(0);
    });

    it('ein beschädigter Vorlauf sperrt das Laden nicht', async () => {
      await entwurfSpeichern(entwurf({ id: 'a', inhalt: 'Bestand' }));
      localStorage.setItem(
        'lifeline-etb-entwuerfe-ausstehend:kaputt',
        JSON.stringify({ stand: 's', entwurf: { inhalt: 'ohne id' } }),
      );
      vi.spyOn(console, 'warn').mockImplementation(() => {});

      expect((await entwuerfeLaden(A, 7)).map((e) => e.inhalt)).toEqual(['Bestand']);
    });

    it('jeder Entwurf hat seinen eigenen Vorlauf — ein zweiter Tab schreibt keinen fremden zurück', async () => {
      const spione = schreibenBrichtAb();
      await entwurfSpeichern(entwurf({ id: 'x', inhalt: 'X' })).catch(() => {});
      await entwurfSpeichern(entwurf({ id: 'y', inhalt: 'Y' })).catch(() => {});
      neuStarten(spione);

      expect(Object.keys(localStorage).sort()).toEqual([
        'lifeline-etb-entwuerfe-ausstehend:x',
        'lifeline-etb-entwuerfe-ausstehend:y',
      ]);
      // Tab A sendet X und entfernt ihn; Tab B speichert Y — ohne X je anzufassen.
      await entwurfEntfernen(entwurf({ id: 'x' }));
      await entwurfSpeichern(entwurf({ id: 'y', inhalt: 'Y2' }));
      expect((await entwuerfeLaden(A, 7)).map((e) => e.inhalt)).toEqual(['Y2']);
    });

    it('ein älterer Vorlauf überschreibt keine jüngere Fassung auf der Platte', async () => {
      const spione = schreibenBrichtAb();
      await entwurfSpeichern(entwurf({ id: 'a', inhalt: 'alt' })).catch(() => {});
      neuStarten(spione);
      // Ein zweiter Tab hat inzwischen eine jüngere Fassung geschrieben — ohne diesen Vorlauf.
      const vorlauf = { ...localStorage };
      await entwurfSpeichern(
        entwurf({ id: 'a', inhalt: 'jung', geaendert_at: '2026-06-22T11:00:00.000Z' }),
      );
      for (const [k, v] of Object.entries(vorlauf)) localStorage.setItem(k, v);

      expect((await entwuerfeLaden(A, 7)).map((e) => e.inhalt)).toEqual(['jung']);
    });
  });
});

/** Ein zweites Fenster kann denselben Entwurf weitergeschrieben haben. */
describe('Entfernt wird genau die gesehene Fassung', () => {
  const SPAETER = '2026-06-22T10:05:00.000Z';
  const gesehen = entwurf({ fassung: 'f1', inhalt: 'Damm' });
  const inhalte = async () => (await entwuerfeLaden(A, 7)).map((e) => e.inhalt);
  const VORLAUF = 'lifeline-etb-entwuerfe-ausstehend:a';
  /** Ein anderes Fenster hat vermerkt, seine Transaktion steht noch aus. */
  const notiere = (e: EtbEntwurf) =>
    localStorage.setItem(VORLAUF, JSON.stringify({ stand: 'dort', entwurf: e }));

  it.each([
    ['jünger', { fassung: 'f2', geaendert_at: SPAETER }],
    ['in derselben Millisekunde', { fassung: 'f2' }],
    ['mit zurückgestellter Uhr', { fassung: 'f2', geaendert_at: '2026-06-22T09:00:00.000Z' }],
    ['aus einem Tab mit altem Bundle, das die Fassung mitschleppt', { geaendert_at: SPAETER }],
    ['mit einer Datei, die hier niemand sah', { datei_namen: ['foto.jpg'] }],
  ])('eine andere bleibt: %s', async (_, dort) => {
    const andere = { ...gesehen, inhalt: 'Damm bei km 4', ...dort };
    await entwurfSpeichern(andere);
    expect(await entwurfEntfernen(gesehen)).toMatchObject({ id: 'a', inhalt: 'Damm bei km 4' });
    expect(await inhalte()).toEqual(['Damm bei km 4']);
    expect(localStorage.length).toBe(0);
    // Wer sie sah, wird sie los.
    expect(await entwurfEntfernen(andere)).toBeNull();
    expect(await inhalte()).toEqual([]);
  });

  it.each([
    ['ohne Feld', {}],
    ['mit Dateien, die man sah', { datei_namen: ['a.jpg'] }],
  ])('Altbestand geht wie bisher: %s', async (_, over) => {
    await entwurfSpeichern(entwurf(over));
    expect(await entwurfEntfernen(entwurf(over))).toBeNull();
    expect(await inhalte()).toEqual([]);
  });

  it.each([
    ['jünger', SPAETER],
    ['mit zurückgestellter Uhr', '2026-06-22T09:00:00.000Z'],
  ])('eine Fassung, die erst im Vorlauf steht, bleibt dort: %s', async (_, geaendert_at) => {
    await entwurfSpeichern(gesehen);
    const dort = { ...gesehen, fassung: 'f2', inhalt: 'Damm bei km 4', geaendert_at };
    notiere(dort);
    expect(await entwurfEntfernen(gesehen)).toMatchObject({ inhalt: 'Damm bei km 4' });
    expect(JSON.parse(localStorage.getItem(VORLAUF)!).entwurf).toEqual(dort);
  });

  it('bricht das Entfernen ab, holt das Laden es nach, aber nicht gegen eine andere Fassung', async () => {
    await entwurfSpeichern(gesehen);
    await entwurfSpeichern(entwurf({ id: 'b', fassung: 'b1', inhalt: 'Pumpe' }));
    const spione = schreibenBrichtAb();
    await entwurfEntfernen(gesehen).catch(() => {});
    await entwurfEntfernen(entwurf({ id: 'b', fassung: 'b1' })).catch(() => {});
    neuStarten(spione);
    // Der Auftrag trägt keinen Wortlaut.
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/Damm|Pumpe/);
    notiere({ ...gesehen, fassung: 'f2', inhalt: 'Damm bei km 4', geaendert_at: SPAETER });

    expect(await inhalte()).toEqual(['Damm bei km 4']);
    expect(localStorage.length).toBe(0);
    expect(await inhalte()).toEqual(['Damm bei km 4']);
  });

  describe('gesendet', () => {
    const dort = {
      ...gesehen,
      fassung: 'f2',
      von: 'EA Süd',
      geaendert_at: SPAETER,
      datei_namen: ['a.jpg'],
      hochgeladen: [{ name: 'a.jpg', size: 1, lastModified: 1, anhang_id: 5 }],
    };
    const erwartet = {
      inhalt: 'Damm',
      von: 'EA Süd',
      schon_im_etb: true,
      datei_namen: ['a.jpg'],
      // Die Nummer kann schon am Eintrag hängen: Die Datei fehlt dann, sichtbar.
      hochgeladen: [],
    };

    it('die gesehene geht', async () => {
      await entwurfSpeichern(gesehen);
      expect(await entwurfEntfernen(gesehen, true)).toBeNull();
      expect(await inhalte()).toEqual([]);
    });

    it('eine andere bekommt in derselben Transaktion eine neue Kennung', async () => {
      await entwurfSpeichern(dort);
      await patchZustand('a', { hochgeladen: dort.hochgeladen });
      const geblieben = await entwurfEntfernen(gesehen, true);
      expect(geblieben).toMatchObject(erwartet);
      expect(geblieben!.id).not.toBe('a');
      expect(await entwuerfeLaden(A, 7)).toEqual([geblieben]);
      expect(localStorage.length).toBe(0);
    });

    it('auch eine, die erst im Vorlauf steht', async () => {
      await entwurfSpeichern(gesehen);
      notiere(dort);
      const geblieben = await entwurfEntfernen(gesehen, true);
      expect(await entwuerfeLaden(A, 7)).toEqual([geblieben]);
    });

    it('trägt es ein anderes Fenster vorher nach, entsteht nur einer, und dieses erfährt ihn', async () => {
      await entwurfSpeichern(dort);
      const spione = schreibenBrichtAb();
      await entwurfEntfernen(gesehen, true).catch(() => {});
      neuStarten(spione);
      const auftrag = { ...localStorage };
      const [ersatz] = await entwuerfeLaden(A, 7);
      expect(ersatz).toMatchObject(erwartet);
      // Dort weitergeschrieben; hier kommt derselbe Auftrag noch einmal an.
      await entwurfSpeichern({ ...ersatz, inhalt: 'Damm hält', fassung: 'f3' });
      for (const [k, v] of Object.entries(auftrag)) localStorage.setItem(k, v);
      expect(await inhalte()).toEqual(['Damm hält']);
      expect(localStorage.length).toBe(0);
    });

    it('steht der Ersatz schon und unter der alten Kennung wieder etwas Neues, bleiben beide', async () => {
      await entwurfSpeichern(dort);
      const spione = schreibenBrichtAb();
      await entwurfEntfernen(gesehen, true).catch(() => {});
      neuStarten(spione);
      const auftrag = { ...localStorage };
      const [ersatz] = await entwuerfeLaden(A, 7);
      await entwurfSpeichern({ ...ersatz, inhalt: 'Damm hält', fassung: 'f3' });
      await entwurfSpeichern({ ...dort, inhalt: 'Damm bricht', fassung: 'f4' });
      for (const [k, v] of Object.entries(auftrag)) localStorage.setItem(k, v);
      expect((await inhalte()).sort()).toEqual(['Damm bricht', 'Damm hält']);
    });
  });
});

describe('Bindung an den Benutzer (LFH-767)', () => {
  const STUNDE = 60 * 60 * 1000;
  const jetzt = Date.parse('2026-06-23T12:00:00.000Z');
  const vor = (stunden: number) => new Date(jetzt - stunden * STUNDE).toISOString();

  it('lädt nur die Entwürfe des angegebenen Benutzers, auch aus dem Vorlauf', async () => {
    await entwurfSpeichern(entwurf({ id: 'a', benutzer_id: A, inhalt: 'von A' }));
    await entwurfSpeichern(entwurf({ id: 'b', benutzer_id: B, inhalt: 'von B' }));
    const spione = schreibenBrichtAb();
    await entwurfSpeichern(entwurf({ id: 'c', benutzer_id: A, inhalt: 'A im Vorlauf' })).catch(
      () => {},
    );
    neuStarten(spione);

    expect((await entwuerfeLaden(B, 7)).map((e) => e.inhalt)).toEqual(['von B']);
    expect((await entwuerfeLaden(A, 7)).map((e) => e.inhalt).sort()).toEqual([
      'A im Vorlauf',
      'von A',
    ]);
  });

  it('entwuerfeRaeumen leert Platte, Vorlauf und die Aktiv-Merker, nichts sonst', async () => {
    await entwurfSpeichern(entwurf({ id: 'a' }));
    const spione = schreibenBrichtAb();
    await entwurfSpeichern(entwurf({ id: 'v', inhalt: 'nur im Vorlauf' })).catch(() => {});
    neuStarten(spione);
    localStorage.setItem(aktivSchluessel(A, 7), 'a');
    localStorage.setItem('etb-entwurf-aktiv-7', 'alt');
    localStorage.setItem('lifeline-hub.theme', 'dunkel');

    await entwuerfeRaeumen();

    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toEqual([]);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('lifeline-etb-entwuerfe'))).toEqual(
      [],
    );
    expect(localStorage.getItem(aktivSchluessel(A, 7))).toBeNull();
    expect(localStorage.getItem('etb-entwurf-aktiv-7')).toBeNull();
    expect(localStorage.getItem('lifeline-hub.theme')).toBe('dunkel');
    localStorage.removeItem('lifeline-hub.theme');
  });

  it('mit bestätigter Person: fremde Entwürfe gehen, eigene bleiben unabhängig vom Alter', async () => {
    await entwurfSpeichern(entwurf({ id: 'eigen-alt', benutzer_id: A, geaendert_at: vor(30) }));
    await entwurfSpeichern(entwurf({ id: 'fremd-neu', benutzer_id: B, geaendert_at: vor(1) }));

    await entwuerfeAufraeumen(A, jetzt);

    const rest = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
    expect(rest.map((e) => e.id)).toEqual(['eigen-alt']);
  });

  it('ohne Person: nur Entwürfe älter als 24 h gehen', async () => {
    await entwurfSpeichern(entwurf({ id: 'jung', benutzer_id: A, geaendert_at: vor(23) }));
    await entwurfSpeichern(entwurf({ id: 'alt', benutzer_id: B, geaendert_at: vor(25) }));

    await entwuerfeAufraeumen(null, jetzt);

    const rest = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
    expect(rest.map((e) => e.id)).toEqual(['jung']);
  });

  it('ein fremder Entwurf im Vorlauf landet nicht beim Angemeldeten', async () => {
    const spione = schreibenBrichtAb();
    await entwurfSpeichern(entwurf({ id: 'b', benutzer_id: B, inhalt: 'von B' })).catch(() => {});
    neuStarten(spione);

    await entwuerfeAufraeumen(A, jetzt);

    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toEqual([]);
    expect(Object.keys(localStorage).filter((k) => k.startsWith('lifeline-etb-entwuerfe'))).toEqual(
      [],
    );
  });

  it('ein defekter Vorlauf hält das Aufräumen nicht auf', async () => {
    await entwurfSpeichern(entwurf({ id: 'fremd', benutzer_id: B, geaendert_at: vor(1) }));
    localStorage.setItem('lifeline-etb-entwuerfe-ausstehend:kaputt', '{"stand":"x","entwurf":{}}');
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await entwuerfeAufraeumen(A, jetzt);

    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toEqual([]);
    localStorage.removeItem('lifeline-etb-entwuerfe-ausstehend:kaputt');
  });
});

describe('Leere Entwürfe und verwaiste Merker räumen (LFH-941, design.md D8)', () => {
  const TAG = 24 * 60 * 60 * 1000;
  const vorTagen = (tage: number) => new Date(Date.now() - tage * TAG).toISOString();

  it('räumt beim Laden leere eigene Entwürfe älter als 24 h über alle Einsätze samt Merker', async () => {
    await entwurfSpeichern(
      entwurf({ id: 'leer-alt', einsatz_id: 3, inhalt: ' ', geaendert_at: vorTagen(2) }),
    );
    localStorage.setItem(aktivSchluessel(A, 3), 'leer-alt');

    expect(await entwuerfeLaden(A, 7)).toEqual([]);

    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toEqual([]);
    expect(localStorage.getItem(aktivSchluessel(A, 3))).toBeNull();
  });

  it('behält eine Berichtigung, auch geleert und nach 20 Tagen', async () => {
    await entwurfSpeichern(
      entwurf({
        id: 'b',
        inhalt: '',
        typ: 'berichtigung',
        berichtigt: { id: 910, laufende_nummer: 184, original: { inhalt: 'Pegel' } },
        geaendert_at: vorTagen(20),
      }),
    );
    expect((await entwuerfeLaden(A, 7)).map((e) => e.id)).toEqual(['b']);
  });

  it('behält einen ohne Text, dem noch eine Datei fehlt', async () => {
    await entwurfSpeichern(
      entwurf({ id: 'd', inhalt: '', datei_namen: ['Pegel.jpg'], geaendert_at: vorTagen(20) }),
    );
    expect((await entwuerfeLaden(A, 7)).map((e) => e.id)).toEqual(['d']);
  });

  it('behält Entwürfe mit Text, auch nach 20 Tagen, und frische leere', async () => {
    await entwurfSpeichern(
      entwurf({ id: 'text-alt', einsatz_id: 3, inhalt: 'Lage', geaendert_at: vorTagen(20) }),
    );
    await entwurfSpeichern(
      entwurf({ id: 'von-alt', einsatz_id: 4, inhalt: '', von: 'ELW', geaendert_at: vorTagen(20) }),
    );
    await entwurfSpeichern(
      entwurf({ id: 'leer-frisch', einsatz_id: 5, inhalt: '', geaendert_at: vorTagen(0.5) }),
    );
    localStorage.setItem(aktivSchluessel(A, 3), 'text-alt');

    await entwuerfeLaden(A, 7);

    const ids = ((await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[])
      .map((e) => e.id)
      .sort();
    expect(ids).toEqual(['leer-frisch', 'text-alt', 'von-alt']);
    expect(localStorage.getItem(aktivSchluessel(A, 3))).toBe('text-alt');
  });

  it('räumt verwaiste Merker der Person, nicht die anderer Personen', async () => {
    localStorage.setItem(aktivSchluessel(A, 9), 'weg');
    localStorage.setItem(aktivSchluessel(B, 9), 'fremd');
    await entwuerfeLaden(A, 7);
    expect(localStorage.getItem(aktivSchluessel(A, 9))).toBeNull();
    expect(localStorage.getItem(aktivSchluessel(B, 9))).toBe('fremd');
    localStorage.removeItem(aktivSchluessel(B, 9));
  });

  it('lässt einen leeren Entwurf einer anderen Person stehen', async () => {
    await entwurfSpeichern(
      entwurf({
        id: 'leer-b',
        benutzer_id: B,
        einsatz_id: 3,
        inhalt: '',
        geaendert_at: vorTagen(3),
      }),
    );
    await entwuerfeLaden(A, 7);
    expect(await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')).toHaveLength(1);
  });

  it('lässt einen leeren Altentwurf stehen, an dem ein anderer Tab gerade schreibt', async () => {
    await entwurfSpeichern(
      entwurf({ id: 'leer-alt', einsatz_id: 3, inhalt: '', geaendert_at: vorTagen(2) }),
    );
    // Der andere Tab merkt seinen Auftrag vor, nachdem dieser Tab nachgetragen hat und bevor er
    // räumt — also beim Öffnen des Räum-Cursors.
    const oeffnen = IDBIndex.prototype.openCursor;
    vi.spyOn(IDBIndex.prototype, 'openCursor').mockImplementation(function (
      this: IDBIndex,
      ...args
    ) {
      localStorage.setItem(
        'lifeline-etb-entwuerfe-ausstehend:leer-alt',
        JSON.stringify({
          stand: 'anderer-tab',
          entwurf: entwurf({
            id: 'leer-alt',
            einsatz_id: 3,
            inhalt: 'gerade getippt',
            geaendert_at: new Date().toISOString(),
          }),
        }),
      );
      return oeffnen.apply(this, args);
    });
    await entwuerfeLaden(A, 7);
    vi.restoreAllMocks();
    expect((await entwuerfeLaden(A, 3)).map((e) => e.inhalt)).toEqual(['gerade getippt']);
  });

  it('verliert keinen offenen Vorlauf', async () => {
    const spione = schreibenBrichtAb();
    await entwurfSpeichern(
      entwurf({
        id: 'vorlauf',
        einsatz_id: 3,
        inhalt: 'nur im Vorlauf',
        geaendert_at: vorTagen(5),
      }),
    ).catch(() => {});
    neuStarten(spione);
    await entwuerfeLaden(A, 7);
    expect((await entwuerfeLaden(A, 3)).map((e) => e.id)).toEqual(['vorlauf']);
  });
});

describe('Bindung an die Instanz (LLH-2205)', () => {
  const EIGEN = 'a'.repeat(32);
  const FREMD = 'f'.repeat(32);
  const jetzt = Date.parse('2026-06-23T12:00:00.000Z');

  afterEach(() => setzeSpeicherKennung(undefined));

  it('ein Entwurf trägt die Kennung des Tabs', async () => {
    setzeSpeicherKennung(EIGEN);
    await entwurfSpeichern(entwurf({ id: 'neu' }));

    const roh = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
    expect(roh.map((e) => e.instanz)).toEqual([EIGEN]);
  });

  it('Speichern überschreibt die Kennung eines Entwurfs nie, es ergänzt nur eine fehlende', async () => {
    setzeSpeicherKennung(EIGEN);
    await entwurfSpeichern(entwurf({ id: 'fremd', instanz: FREMD }));
    await entwurfSpeichern(entwurf({ id: 'alt' }));

    const roh = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
    expect(roh.map((e) => [e.id, e.instanz]).sort()).toEqual([
      ['alt', EIGEN],
      ['fremd', FREMD],
    ]);
  });

  it('die Übernahme bindet nur eigene Entwürfe ohne Kennung und löscht nichts', async () => {
    await entwurfSpeichern(entwurf({ id: 'alt' }));
    await entwurfSpeichern(entwurf({ id: 'fremd', instanz: FREMD }));
    await entwurfSpeichern(entwurf({ id: 'anderer', benutzer_id: B }));

    expect(await entwuerfeAltbestandUebernehmen(A, EIGEN)).toBe(1);
    expect(await entwuerfeAltbestandUebernehmen(A, EIGEN)).toBe(0);

    const rest = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
    expect(rest.map((e) => [e.id, e.instanz]).sort()).toEqual([
      ['alt', EIGEN],
      ['anderer', undefined],
      ['fremd', FREMD],
    ]);
  });

  it('LLH-2378: Entwürfe unter der instanzweiten Kennung von vor dem Update bleiben und gehen über', async () => {
    setzeUebergangsKennung('instanzweit-alt');
    try {
      await entwurfSpeichern(entwurf({ id: 'vor-update', instanz: 'instanzweit-alt' }));
      await entwurfSpeichern(entwurf({ id: 'geloescht', instanz: FREMD }));
      expect((await entwuerfeLaden(A, 7, EIGEN)).map((e) => e.id)).toEqual(['vor-update']);
      await entwuerfeAufraeumen(A, Date.parse('2026-06-22T11:00:00.000Z'), EIGEN);

      const rest = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
      // Ein Entwurf eines anderen Kontos gleicher ID (FREMD) geht, der von vor dem Update bleibt.
      expect(rest.map((e) => [e.id, e.instanz])).toEqual([['vor-update', EIGEN]]);
    } finally {
      setzeUebergangsKennung(undefined);
    }
  });

  it('LLH-2378: ein Entwurf von vor der Anlage des Kontos geht nicht über', async () => {
    setzeUebergangsKennung('instanzweit-alt');
    try {
      // erstellt 10:00 UTC; das Konto gleicher ID entstand erst 10:30 UTC (Spalte des Servers).
      await entwurfSpeichern(entwurf({ id: 'geloescht', instanz: 'instanzweit-alt' }));
      await entwurfSpeichern(entwurf({ id: 'ohne' }));
      const konto = '2026-06-22 10:30:00';

      expect(await entwuerfeLaden(A, 7, EIGEN, konto)).toEqual([]);
      expect(await entwuerfeAltbestandUebernehmen(A, EIGEN, konto)).toBe(0);
      await entwuerfeAufraeumen(A, Date.parse('2026-06-22T11:00:00.000Z'), EIGEN, konto);

      const rest = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
      expect(rest.map((e) => [e.id, e.instanz]).sort()).toEqual([
        ['geloescht', 'instanzweit-alt'],
        ['ohne', undefined],
      ]);
      expect(await entwuerfeAltbestandUebernehmen(A, EIGEN, '2026-06-22 09:00:00')).toBe(2);
    } finally {
      setzeUebergangsKennung(undefined);
    }
  });

  it('ein Entwurf derselben ID an einer anderen Instanz ist unsichtbar', async () => {
    await entwurfSpeichern(entwurf({ id: 'eigen', instanz: EIGEN }));
    await entwurfSpeichern(entwurf({ id: 'fremd', instanz: FREMD }));
    await entwurfSpeichern(entwurf({ id: 'alt' }));

    expect((await entwuerfeLaden(A, 7, EIGEN)).map((e) => e.id).sort()).toEqual(['alt', 'eigen']);
  });

  it('beim Aufräumen gehen Entwürfe fremder Kennung, Altentwürfe übernimmt die Person', async () => {
    await entwurfSpeichern(entwurf({ id: 'eigen', instanz: EIGEN }));
    await entwurfSpeichern(entwurf({ id: 'fremd', instanz: FREMD }));
    await entwurfSpeichern(entwurf({ id: 'alt' }));

    await entwuerfeAufraeumen(A, jetzt, EIGEN);

    const rest = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
    expect(rest.map((e) => [e.id, e.instanz]).sort()).toEqual([
      ['alt', EIGEN],
      ['eigen', EIGEN],
    ]);
  });

  it('ohne bekannte Kennung zählt allein die Benutzer-ID', async () => {
    await entwurfSpeichern(entwurf({ id: 'fremd', instanz: FREMD }));

    await entwuerfeAufraeumen(A, jetzt);

    const rest = (await rohLesen('lifeline-etb-entwuerfe', 'entwuerfe')) as EtbEntwurf[];
    expect(rest.map((e) => [e.id, e.instanz])).toEqual([['fremd', FREMD]]);
  });
});
