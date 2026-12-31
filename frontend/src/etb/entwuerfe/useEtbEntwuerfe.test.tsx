// frontend/src/etb/entwuerfe/useEtbEntwuerfe.test.tsx
import { StrictMode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as entwurfStore from './entwurfStore';
import { entwuerfeLaden, entwuerfeLeerenFuerTests, entwurfSpeichern } from './entwurfStore';
import type { EtbEntwurf } from './entwurfModell';
import { beginUnterwegs } from './unterwegs';
import { useEtbEntwuerfe } from './useEtbEntwuerfe';

/** Angemeldete Person (LFH-767): Der Hook lädt und schreibt nur ihre Entwürfe. */
const ICH = 11;

function entwurf(over: Partial<EtbEntwurf> = {}): EtbEntwurf {
  return {
    id: 'vorhanden',
    benutzer_id: ICH,
    einsatz_id: 7,
    inhalt: 'Bestand',
    typ: 'meldung',
    erstellt_at: '2026-06-22T10:00:00.000Z',
    geaendert_at: '2026-06-22T10:00:00.000Z',
    ...over,
  };
}

beforeEach(async () => {
  await entwuerfeLeerenFuerTests();
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useEtbEntwuerfe', () => {
  it('LFH-894: ein neuer Entwurf trägt kein Von/An, der Standard kommt erst beim Anzeigen', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    expect(result.current.entwuerfe[0].von).toBeUndefined();
    expect(result.current.entwuerfe[0].an).toBeUndefined();
  });

  it.each(['Eigener Empfänger', undefined])(
    'geladener Entwurf bleibt maßgeblich (%s)',
    async (an) => {
      await entwurfSpeichern(entwurf({ an }));
      const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
      await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
      expect(result.current.entwuerfe[0].an).toBe(an);
    },
  );

  it('garantiert nach dem Laden mindestens einen (leeren) Entwurf', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    expect(result.current.entwuerfe[0].inhalt).toBe('');
    expect(result.current.aktiverId).toBe(result.current.entwuerfe[0].id);
  });

  it('lädt vorhandene Entwürfe statt einen neuen anzulegen', async () => {
    await entwurfSpeichern(entwurf());
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    expect(result.current.entwuerfe[0].inhalt).toBe('Bestand');
  });

  it('persistiert einen Entwurf erst bei nicht-leerer Aktualisierung', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    const id = result.current.entwuerfe[0].id;

    // leerer Default-Tab ist NICHT in idb
    expect(await entwuerfeLaden(ICH, 7)).toHaveLength(0);

    await act(async () => {
      result.current.entwurfAktualisieren(id, { inhalt: 'Pumpe', typ: 'meldung', metadaten: {} });
    });
    await waitFor(async () => expect(await entwuerfeLaden(ICH, 7)).toHaveLength(1));
    expect((await entwuerfeLaden(ICH, 7))[0].inhalt).toBe('Pumpe');
  });

  it('LFH-748: ein geleerter Entwurf mit Dateien bleibt gespeichert, ohne fällt er weg', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    const id = result.current.entwuerfe[0].id;
    const leer = { inhalt: '', typ: 'meldung' as const, metadaten: {} };

    await act(async () => {
      result.current.entwurfAktualisieren(id, { ...leer, inhalt: 'Pumpe' });
    });
    await waitFor(async () => expect(await entwuerfeLaden(ICH, 7)).toHaveLength(1));

    // Der geleerte Stand wird gespeichert, nicht entfernt und nicht mit dem alten Text.
    act(() => result.current.setDateien(id, { datei_namen: ['a.jpg'], hochgeladen: [] }));
    await act(async () => {
      result.current.entwurfAktualisieren(id, leer);
    });
    await waitFor(async () => expect((await entwuerfeLaden(ICH, 7))[0]?.inhalt).toBe(''));
    expect(await entwuerfeLaden(ICH, 7)).toHaveLength(1);

    act(() => result.current.setDateien(id, { datei_namen: [], hochgeladen: [] }));
    await waitFor(async () => expect(await entwuerfeLaden(ICH, 7)).toHaveLength(0));
  });

  it('neuerEntwurf öffnet einen weiteren Tab und aktiviert ihn', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    act(() => result.current.neuerEntwurf());
    expect(result.current.entwuerfe).toHaveLength(2);
    expect(result.current.aktiverId).toBe(result.current.entwuerfe[1].id);
  });

  it('entwurfSchliessen entfernt aus idb; beim letzten entsteht ein neuer leerer', async () => {
    await entwurfSpeichern(entwurf({ id: 'x', inhalt: 'A' }));
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));

    await act(async () => {
      await result.current.entwurfSchliessen('x');
    });
    expect(await entwuerfeLaden(ICH, 7)).toHaveLength(0);
    expect(result.current.entwuerfe).toHaveLength(1); // neuer leerer Tab
    expect(result.current.entwuerfe[0].inhalt).toBe('');
  });

  it('entwurfSchliessen beginnt den Folgeentwurf im übergebenen Typ (LLH-1112)', async () => {
    await entwurfSpeichern(entwurf({ id: 'x', inhalt: 'A' }));
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    await act(async () => {
      await result.current.entwurfSchliessen('x', {}, 'anordnung');
    });
    expect(result.current.entwuerfe[0].typ).toBe('anordnung');
  });

  it('LFH-1139: scheitert das Entfernen, schließt der Reiter trotzdem und hält den Grund', async () => {
    await entwurfSpeichern(entwurf({ id: 'A', inhalt: 'A' }));
    await entwurfSpeichern(entwurf({ id: 'B', inhalt: 'B' }));
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(2));
    const grund = new Error('Speicher gesperrt');
    vi.spyOn(entwurfStore, 'entwurfEntfernen').mockRejectedValueOnce(grund);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // Verwirft ohne Ablehnung: der Aufrufer ruft mit `void`, ein Wurf bliebe unbehandelt.
    await act(async () => {
      await expect(result.current.entwurfSchliessen('B')).resolves.toBeUndefined();
    });
    expect(result.current.entwuerfe.map((e) => e.id)).toEqual(['A']);
    expect(result.current.schliessFehler).toBe(grund);
    // Der Plattenfehler bleibt für die Fehlersuche im Protokoll.
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ETB-Entwürfe'), grund);

    // Das nächste Schließen räumt den Grund.
    await act(async () => {
      await result.current.entwurfSchliessen('A');
    });
    expect(result.current.schliessFehler).toBeNull();
  });

  it('LFH-1139: bricht die Plattentransaktion ab, holt das nächste Laden das Entfernen nach', async () => {
    // Ohne Attrappe des Speichers: der Reiter darf nur schließen, weil `entwurfEntfernen` den
    // Auftrag vor dem ersten `await` im Vorlauf vermerkt (LFH-521).
    await entwurfSpeichern(entwurf({ id: 'A', inhalt: 'A' }));
    await entwurfSpeichern(entwurf({ id: 'B', inhalt: 'B' }));
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(2));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loeschen = IDBObjectStore.prototype.delete;
    const spion = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      const anfrage = loeschen.apply(this, args);
      this.transaction.abort();
      return anfrage;
    });

    await act(async () => {
      await result.current.entwurfSchliessen('B');
    });
    expect(result.current.schliessFehler).not.toBeNull();
    expect(result.current.entwuerfe.map((e) => e.id)).toEqual(['A']);
    spion.mockRestore();

    expect((await entwuerfeLaden(ICH, 7)).map((e) => e.id)).toEqual(['A']);
  });

  it('LFH-1139: der Grund lässt sich verwerfen', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    vi.spyOn(entwurfStore, 'entwurfEntfernen').mockRejectedValueOnce(new Error('voll'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await act(async () => {
      await result.current.entwurfSchliessen(result.current.entwuerfe[0].id);
    });
    expect(result.current.schliessFehler).not.toBeNull();
    act(() => result.current.schliessFehlerVerwerfen());
    expect(result.current.schliessFehler).toBeNull();
  });

  it('LLH-1152: bricht im 409-Pfad das Entfernen ab, steht der Wortlaut nach dem Laden unter der neuen id', async () => {
    await entwurfSpeichern(entwurf({ id: 'alt', inhalt: 'Wortlaut aus Tab 2' }));
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Echte Platte, nur die Löschtransaktion bricht ab (Plattenfehler beim Entfernen).
    const loeschen = IDBObjectStore.prototype.delete;
    const spion = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementation(function (
      this: IDBObjectStore,
      ...args
    ) {
      const anfrage = loeschen.apply(this, args);
      this.transaction.abort();
      return anfrage;
    });

    let neueId: string | null = null;
    // Wirft nicht: der Aufrufer wirft die 409 weiter, ein Plattenfehler darf sie nicht ersetzen.
    await act(async () => {
      neueId = result.current.entwurfNeuAusweisen('alt');
    });
    expect(neueId).not.toBeNull();
    expect(neueId).not.toBe('alt');
    await waitFor(() =>
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('ETB-Entwürfe'), expect.anything()),
    );
    spion.mockRestore();

    // Neuladen: der Vorlauf trägt das Entfernen der alten id nach, die neue Fassung steht.
    const geladen = await entwuerfeLaden(ICH, 7);
    expect(geladen.map((e) => [e.id, e.inhalt])).toEqual([[neueId, 'Wortlaut aus Tab 2']]);
  });

  it('LLH-1152: scheitert im 409-Pfad das Speichern, bleibt die alte Fassung auf der Platte', async () => {
    await entwurfSpeichern(entwurf({ id: 'alt', inhalt: 'Wortlaut' }));
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(entwurfStore, 'entwurfSpeichern').mockRejectedValueOnce(new Error('voll'));
    const entfernen = vi.spyOn(entwurfStore, 'entwurfEntfernen');

    act(() => void expect(result.current.entwurfNeuAusweisen('alt')).not.toBeNull());
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(entfernen).not.toHaveBeenCalled();
    expect((await entwuerfeLaden(ICH, 7)).map((e) => e.inhalt)).toEqual(['Wortlaut']);
  });

  it('LLH-1152: Plattenfehler beim Aktualisieren und am Zustand landen im Protokoll, nicht als unbehandelte Ablehnung', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    const id = result.current.entwuerfe[0].id;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const speichernGrund = new Error('Speichern gesperrt');
    const entfernenGrund = new Error('Entfernen gesperrt');
    const zustandGrund = new Error('Zustand gesperrt');
    vi.spyOn(entwurfStore, 'entwurfSpeichern').mockRejectedValueOnce(speichernGrund);
    vi.spyOn(entwurfStore, 'patchZustand').mockRejectedValueOnce(zustandGrund);
    vi.spyOn(entwurfStore, 'entwurfEntfernen').mockRejectedValueOnce(entfernenGrund);

    await act(async () => {
      result.current.entwurfAktualisieren(id, { inhalt: 'Pumpe', typ: 'meldung', metadaten: {} });
      result.current.entwurfAktualisieren(id, { inhalt: '', typ: 'meldung', metadaten: {} });
      result.current.setBeiseite(id, null);
    });
    await waitFor(() => expect(warn).toHaveBeenCalledTimes(3));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ETB-Entwürfe'), speichernGrund);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ETB-Entwürfe'), entfernenGrund);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('ETB-Entwürfe'), zustandGrund);
  });

  it('persistiert unter StrictMode nur einmal — keine idb-Writes im setEntwuerfe-Updater (LFH-216)', async () => {
    const speichernSpy = vi.spyOn(entwurfStore, 'entwurfSpeichern');
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7), { wrapper: StrictMode });
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    const id = result.current.entwuerfe[0].id;
    speichernSpy.mockClear();

    await act(async () => {
      result.current.entwurfAktualisieren(id, { inhalt: 'Pumpe', typ: 'meldung', metadaten: {} });
    });
    await waitFor(async () => expect(await entwuerfeLaden(ICH, 7)).toHaveLength(1));

    // Der setEntwuerfe-Updater wird unter StrictMode doppelt invoked; liegt der idb-Write
    // im Updater, läuft er doppelt. Aus dem Updater gezogen → genau ein Write.
    expect(speichernSpy).toHaveBeenCalledTimes(1);
  });

  it('schnelles Doppel-Schließen lässt keinen Zombie-Tab zurück (LFH-214-Review)', async () => {
    // Zwei entwurfSchliessen ohne das erste await abzuwarten: funktionale setEntwuerfe-Updater
    // müssen chainen (prev = frisch committeter State), damit der zweite Close auf dem Ergebnis
    // des ersten aufsetzt. Ein Closure-Snapshot / Plain-Value-Setter ließe stattdessen den
    // zuletzt geschlossenen Tab als In-Memory-Zombie zurück.
    await entwurfSpeichern(entwurf({ id: 'A', inhalt: 'A' }));
    await entwurfSpeichern(entwurf({ id: 'B', inhalt: 'B' }));
    await entwurfSpeichern(entwurf({ id: 'C', inhalt: 'C' }));
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(3));

    await act(async () => {
      const p1 = result.current.entwurfSchliessen('B');
      const p2 = result.current.entwurfSchliessen('C');
      await Promise.all([p1, p2]);
    });
    expect(result.current.entwuerfe.map((e) => e.id)).toEqual(['A']);
  });
});

describe('Entwurf von außen (LLH-1492, „Neu erfassen“ am Spiegel)', () => {
  it('eine schon offene Erfassung übernimmt den angelegten Entwurf und macht ihn aktiv', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    await act(async () => {
      await entwurfStore.createAndActivateEntwurf(ICH, 7, {
        inhalt: 'Neu aus Antrag',
        typ: 'lage',
      });
    });
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(2));
    const neu = result.current.entwuerfe.find((e) => e.inhalt === 'Neu aus Antrag')!;
    expect(neu.typ).toBe('lage');
    expect(result.current.aktiverId).toBe(neu.id);
  });

  it('nimmt keinen Entwurf eines anderen Einsatzes oder einer anderen Person', async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(result.current.entwuerfe).toHaveLength(1));
    await act(async () => {
      await entwurfStore.createAndActivateEntwurf(ICH, 8, { inhalt: 'anderer', typ: 'meldung' });
      await entwurfStore.createAndActivateEntwurf(99, 7, { inhalt: 'fremd', typ: 'meldung' });
    });
    expect(result.current.entwuerfe).toHaveLength(1);
  });
});

describe('Berichtigung und Beiseitegelegtes', () => {
  const EINTRAG = {
    id: 910,
    lfd_nr: 184,
    inhalt: 'Pegel 3,20 m',
    von: 'EA Nord',
    an: 'ELW 1',
    meldeweg: 'funk' as const,
  };
  /** Wie die Schreibzeile, anders als die Reiter des ETB. */
  const renderZeile = async () => {
    const ansicht = renderHook(() => useEtbEntwuerfe(ICH, 7, { mitBerichtigungen: true }));
    await waitFor(() => expect(ansicht.result.current.entwuerfe).not.toHaveLength(0));
    return ansicht;
  };
  const renderReiter = async () => {
    const ansicht = renderHook(() => useEtbEntwuerfe(ICH, 7));
    await waitFor(() => expect(ansicht.result.current.entwuerfe).not.toHaveLength(0));
    return ansicht;
  };
  const aktiver = ({ result }: Awaited<ReturnType<typeof renderZeile>>) =>
    result.current.entwuerfe.find((e) => e.id === result.current.aktiverId)!;

  it('ein alter Entwurf ohne die Felder ist keine Berichtigung und liegt nicht beiseite', async () => {
    await entwurfSpeichern(entwurf());
    const ansicht = await renderZeile();
    expect(aktiver(ansicht)).toMatchObject({ id: 'vorhanden', inhalt: 'Bestand' });
    expect(aktiver(ansicht).berichtigt ?? null).toBeNull();
    expect(aktiver(ansicht).beiseite ?? null).toBeNull();
    expect(aktiver(ansicht).datei_namen ?? []).toEqual([]);
  });

  it('steht neben dem begonnenen Eintrag, und beide überleben das Neuladen', async () => {
    await entwurfSpeichern(entwurf());
    const vorher = await renderZeile();
    act(() => {
      vorher.result.current.setBeiseite('vorhanden', {
        seit: '2026-06-22T11:00:00.000Z',
        wartet: true,
      });
      vorher.result.current.addBerichtigung(EINTRAG);
    });
    const { id } = aktiver(vorher);
    await waitFor(async () => expect(await entwuerfeLaden(ICH, 7)).toHaveLength(2));
    vorher.unmount();

    const nachher = await renderZeile();
    expect(aktiver(nachher)).toMatchObject({
      id,
      typ: 'berichtigung',
      inhalt: 'Pegel 3,20 m',
      von: 'EA Nord',
      an: 'ELW 1',
      meldeweg: 'funk',
      berichtigt: { id: 910, laufende_nummer: 184 },
    });
    expect(nachher.result.current.entwuerfe.find((e) => e.id === 'vorhanden')).toMatchObject({
      inhalt: 'Bestand',
      beiseite: { wartet: true },
      // Beiseitelegen ist keine Änderung am Text: Eine jüngere Fassung gewänne sonst nicht.
      geaendert_at: '2026-06-22T10:00:00.000Z',
    });
  });

  it('eine geleerte Berichtigung bleibt gespeichert', async () => {
    const ansicht = await renderZeile();
    act(() => ansicht.result.current.addBerichtigung(EINTRAG));
    act(() =>
      ansicht.result.current.entwurfAktualisieren(aktiver(ansicht).id, {
        inhalt: '',
        typ: 'berichtigung',
        metadaten: {},
      }),
    );
    await waitFor(async () =>
      expect(await entwuerfeLaden(ICH, 7)).toMatchObject([{ inhalt: '', berichtigt: { id: 910 } }]),
    );
  });

  it('die Reiter des ETB zeigen eine Berichtigung nie, auch nicht als einzigen Entwurf', async () => {
    const zeile = await renderZeile();
    act(() => zeile.result.current.addBerichtigung(EINTRAG));
    await waitFor(async () => expect(await entwuerfeLaden(ICH, 7)).toHaveLength(1));
    zeile.unmount();
    const reiter = await renderReiter();
    expect(reiter.result.current.entwuerfe).toMatchObject([{ inhalt: '', typ: 'meldung' }]);
    expect(await entwuerfeLaden(ICH, 7)).toMatchObject([{ berichtigt: { id: 910 } }]);
  });

  it('ohne gültigen Merker beginnt die Zeile nie mit einem, der beiseite liegt oder hinausgeht', async () => {
    await entwurfSpeichern(
      entwurf({ id: 'weg', beiseite: { seit: '2026-06-22T11:00:00.000Z', wartet: false } }),
    );
    await entwurfSpeichern(entwurf({ id: 'raus' }));
    beginUnterwegs('raus');
    const ansicht = await renderZeile();
    expect(aktiver(ansicht)).toMatchObject({ inhalt: '' });
    expect(ansicht.result.current.entwuerfe).toHaveLength(3);
    // Auch nach dem Schließen geht es mit ihm nicht weiter, und ändern lässt er sich nicht.
    await act(() => ansicht.result.current.entwurfSchliessen('weg'));
    const { id } = aktiver(ansicht);
    await act(() => ansicht.result.current.entwurfSchliessen(id));
    expect(aktiver(ansicht)).toMatchObject({ inhalt: '' });
    act(() =>
      ansicht.result.current.entwurfAktualisieren('raus', {
        inhalt: 'Anders',
        typ: 'meldung',
        metadaten: {},
      }),
    );
    expect(ansicht.result.current.entwuerfe).toContainEqual(
      expect.objectContaining({ id: 'raus', inhalt: 'Bestand' }),
    );
  });

  it('merkt Dateinamen, auch ohne Text, und die Reiter verlieren sie beim Speichern nicht', async () => {
    const zeile = await renderZeile();
    const { id } = aktiver(zeile);
    act(() => zeile.result.current.setDateien(id, { datei_namen: ['Pegel.jpg'], hochgeladen: [] }));
    await waitFor(async () =>
      expect(await entwuerfeLaden(ICH, 7)).toMatchObject([{ id, datei_namen: ['Pegel.jpg'] }]),
    );
    zeile.unmount();
    const reiter = await renderReiter();
    act(() =>
      reiter.result.current.entwurfAktualisieren(id, {
        inhalt: 'Pumpe',
        typ: 'meldung',
        metadaten: {},
      }),
    );
    await waitFor(async () =>
      expect(await entwuerfeLaden(ICH, 7)).toMatchObject([
        { inhalt: 'Pumpe', datei_namen: ['Pegel.jpg'] },
      ]),
    );
  });

  it('ohne Text und ohne Dateinamen ist der Entwurf wieder weg', async () => {
    const zeile = await renderZeile();
    const { id } = aktiver(zeile);
    act(() => zeile.result.current.setDateien(id, { datei_namen: ['Pegel.jpg'], hochgeladen: [] }));
    await waitFor(async () => expect(await entwuerfeLaden(ICH, 7)).toHaveLength(1));
    act(() => zeile.result.current.setDateien(id, { datei_namen: [], hochgeladen: [] }));
    await waitFor(async () => expect(await entwuerfeLaden(ICH, 7)).toEqual([]));
  });

  it('eine neue id nach 409 erfährt auch eine zweite Fläche, die den Entwurf hält', async () => {
    await entwurfSpeichern(entwurf());
    const alte = await renderZeile();
    const neue = await renderZeile();
    let id: string | null = null;
    act(() => {
      id = alte.result.current.entwurfNeuAusweisen('vorhanden');
    });
    expect(neue.result.current.entwuerfe.map((e) => e.id)).toEqual([id]);
    expect(neue.result.current.aktiverId).toBe(id);
  });
});

/**
 * Zwei Fenster am selben Entwurf, jedes mit seiner eigenen Fassung im Speicher. Was nur den Zustand am
 * Entwurf betrifft, fasst den Wortlaut auf der Platte nie an. Tippen beide, gilt weiter die letzte
 * Fassung.
 */
describe('Zwei Fenster', () => {
  const SEIT = { seit: '2026-06-22T11:00:00.000Z', wartet: false };
  const open = async () => {
    const { result } = renderHook(() => useEtbEntwuerfe(ICH, 7, { mitBerichtigungen: true }));
    await waitFor(() => expect(result.current.entwuerfe).not.toHaveLength(0));
    return result;
  };
  const write = (fenster: Awaited<ReturnType<typeof open>>, inhalt: string) =>
    act(() =>
      fenster.current.entwurfAktualisieren('vorhanden', { inhalt, typ: 'meldung', metadaten: {} }),
    );
  /** Ändert in einem anderen Fenster: Dessen Ereignis kommt hier nicht an, nur die Platte ist gemeinsam. */
  const changeElsewhere = (change: () => void) => {
    const spion = vi.spyOn(window, 'dispatchEvent').mockReturnValue(true);
    act(change);
    spion.mockRestore();
  };
  /** Lässt die Schreibaufträge auslaufen. */
  const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));

  it('Beiseitelegen im einen schreibt nicht den alten Wortlaut über den des anderen', async () => {
    await entwurfSpeichern(entwurf());
    const [a, b] = [await open(), await open()];
    write(a, 'Damm bei km 4 gebrochen');
    changeElsewhere(() => b.current.setBeiseite('vorhanden', SEIT));
    await settle();
    expect(await entwuerfeLaden(ICH, 7)).toMatchObject([
      { inhalt: 'Damm bei km 4 gebrochen', beiseite: SEIT },
    ]);
  });

  it('und Tippen im anderen nimmt nicht zurück, was dieses am Zustand geändert hat', async () => {
    await entwurfSpeichern(entwurf());
    const [a, b] = [await open(), await open()];
    changeElsewhere(() => b.current.setBeiseite('vorhanden', SEIT));
    write(a, 'Damm bei km 4 gebrochen');
    await settle();
    expect(await entwuerfeLaden(ICH, 7)).toMatchObject([
      { inhalt: 'Damm bei km 4 gebrochen', beiseite: SEIT },
    ]);
  });

  it('im einen gesendet, im anderen beiseitegelegt: Er kommt nicht wieder', async () => {
    await entwurfSpeichern(entwurf());
    const [a, b] = [await open(), await open()];
    await act(() => a.current.entwurfSchliessen('vorhanden'));
    changeElsewhere(() => b.current.setBeiseite('vorhanden', SEIT));
    await settle();
    expect(await entwuerfeLaden(ICH, 7)).toEqual([]);
  });

  it('was das eine am Zustand ändert, bevor die Platte antwortet, geht beim Neuladen nicht verloren', async () => {
    await entwurfSpeichern(entwurf());
    const b = await open();
    // Die Seite geht zu, bevor die Transaktion beginnt.
    const get = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new Error('zu');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const oben = [{ name: 'a.jpg', size: 3, lastModified: 1, anhang_id: 33 }];
    act(() => b.current.setDateien('vorhanden', { datei_namen: ['a.jpg'], hochgeladen: oben }));
    await settle();
    get.mockRestore();
    expect(await entwuerfeLaden(ICH, 7)).toMatchObject([
      { inhalt: 'Bestand', datei_namen: ['a.jpg'], hochgeladen: oben },
    ]);
  });

  it('und legt einen inzwischen gesendeten auch dann nicht wieder an, einen eigenen neuen schon', async () => {
    await entwurfSpeichern(entwurf());
    const [a, b] = [await open(), await open()];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const zu = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new Error('zu');
    });
    changeElsewhere(() => b.current.setBeiseite('vorhanden', SEIT));
    act(() => b.current.neuerEntwurf());
    const neu = b.current.aktiverId!;
    act(() => b.current.setDateien(neu, { datei_namen: ['a.jpg'], hochgeladen: [] }));
    await settle();
    zu.mockRestore();
    await act(() => a.current.entwurfSchliessen('vorhanden'));
    expect(await entwuerfeLaden(ICH, 7)).toMatchObject([{ id: neu, datei_namen: ['a.jpg'] }]);
  });
});
