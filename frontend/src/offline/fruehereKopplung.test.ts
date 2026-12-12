import { renderHook, waitFor } from '@testing-library/react';
import * as queue from './queue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GeraetAnzeige } from '../api/types';
import { rohLesen } from '../test/rohIdb';
import { setzeSpeicherKennung } from '../auth/identitaet';
import {
  discardFruehereKopplung,
  countFruehereKopplung,
  loadGeraetKonten,
  confirmGeraetKonto,
  useFruehereKopplungCount,
} from './fruehereKopplung';
import {
  QUEUE_KANAL,
  queueEinreihen,
  queueLeerenFuerTests,
  queueZaehlerLaden,
  schreibaktionAblehnen,
  schreibaktionEinreihen,
  schreibaktionenAbgelehntLaden,
  schreibaktionenLaden,
  type OfflineSchreibaktion,
} from './queue';

const ALT = 41;
const NEU = 42;
const PERSON = 7;

function geraet(teil: Partial<GeraetAnzeige> = {}): GeraetAnzeige {
  return {
    kopplung_id: 3,
    einsatz_id: 7,
    ansicht: 'uhs-tablet',
    stelle_id: 2,
    uhs_id: 2,
    stelle: 'UHS Nord',
    bezeichnung: 'Tablet 1',
    laeuft_ab_at: '2026-11-01 18:00:00',
    ...teil,
  };
}

const sichtung = (cid: string): OfflineSchreibaktion => ({
  art: 'sichtung',
  person_id: 10,
  bezeichnung: 'R-012',
  daten: { kategorie: 'sk1', notiz: null, client_id: cid, zeitpunkt_at: '2026-11-01 14:10:00' },
});

beforeEach(async () => {
  await queueLeerenFuerTests();
  localStorage.clear();
  setzeSpeicherKennung(undefined);
});

describe('Vorgemerktes früherer Kopplungen (LLH-1331)', () => {
  it('merkt sich das Gerätekonto, neueste zuerst, ohne Doppel', async () => {
    await confirmGeraetKonto(ALT, geraet());
    await confirmGeraetKonto(NEU, geraet({ stelle_id: 5 }));
    await confirmGeraetKonto(NEU, geraet({ stelle_id: 5 }));
    expect(loadGeraetKonten()).toEqual([
      { benutzer_id: NEU, einsatz_id: 7, ansicht: 'uhs-tablet', stelle_id: 5 },
      { benutzer_id: ALT, einsatz_id: 7, ansicht: 'uhs-tablet', stelle_id: 2 },
    ]);
  });

  it('übernimmt bei gleicher Stelle Ausstehendes und Abgelehntes mit Schlüssel und Erfassungszeit', async () => {
    await confirmGeraetKonto(ALT, geraet());
    await schreibaktionEinreihen(ALT, 7, sichtung('s-1'));
    await schreibaktionEinreihen(ALT, 7, sichtung('s-2'));
    await schreibaktionEinreihen(ALT, 7, sichtung('s-3'));
    const [, zweite] = await schreibaktionenLaden(ALT, 7);
    await schreibaktionAblehnen(ALT, zweite, 'Person nicht in dieser UHS');
    await queueEinreihen(ALT, 7, { typ: 'meldung', inhalt: 'x', client_id: 'etb-1' });

    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4, bezeichnung: 'Tablet 1 neu' }));

    expect(await queueZaehlerLaden(ALT, 7)).toMatchObject({ ausstehend: 0, abgelehnt: 0 });
    expect(await queueZaehlerLaden(NEU, 7)).toMatchObject({ ausstehend: 3, abgelehnt: 1 });
    const offen = await schreibaktionenLaden(NEU, 7);
    expect(offen.map((z) => z.aktion)).toEqual([sichtung('s-1'), sichtung('s-3')]);
    expect((await schreibaktionenAbgelehntLaden(NEU, 7))[0].grund).toBe(
      'Person nicht in dieser UHS',
    );
    expect(loadGeraetKonten().map((k) => k.benutzer_id)).toEqual([NEU, ALT]);
  });

  it('übernimmt Nachzügler eines Tabs der beendeten Kopplung, statt sie zu zählen', async () => {
    await confirmGeraetKonto(ALT, geraet());
    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4 }));
    const { result } = renderHook(() => useFruehereKopplungCount(NEU, true));
    // Nach der Bestätigung reiht ein offener Tab noch unter dem alten Konto ein.
    await schreibaktionEinreihen(ALT, 7, sichtung('spaet-1'));

    await waitFor(async () =>
      expect(await queueZaehlerLaden(NEU, 7)).toMatchObject({ ausstehend: 1 }),
    );
    expect(await queueZaehlerLaden(ALT, 7)).toMatchObject({ ausstehend: 0 });
    expect(result.current).toBe(0);
  });

  it('zählt auch, was ein anderer Tab einreiht (BroadcastChannel)', async () => {
    await confirmGeraetKonto(ALT, geraet());
    const { result } = renderHook(() => useFruehereKopplungCount(null, true));
    await new Promise((r) => setTimeout(r, 20));
    expect(result.current).toBe(0);

    // Der andere Tab reiht ein: hier kommt kein lokales Fenster-Ereignis an …
    const lokal = vi.spyOn(window, 'dispatchEvent').mockImplementation(() => true);
    await schreibaktionEinreihen(ALT, 7, sichtung('anderer-tab'));
    lokal.mockRestore();
    // … nur sein datenloses Signal über den Kanal.
    const andererTab = new BroadcastChannel(QUEUE_KANAL);
    andererTab.postMessage({ typ: 'queue-geaendert' });
    await waitFor(() => expect(result.current).toBe(1));
    andererTab.close();
  });

  it('verwirft passende Nachzügler nie, sondern übernimmt sie', async () => {
    await confirmGeraetKonto(ALT, geraet());
    await confirmGeraetKonto(9, geraet({ stelle_id: 5 }));
    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4 }));
    await schreibaktionEinreihen(ALT, 7, sichtung('spaet-1'));
    await schreibaktionEinreihen(9, 7, sichtung('fremd-1'));

    expect(await discardFruehereKopplung(NEU)).toBe(1);

    expect(await queueZaehlerLaden(NEU, 7)).toMatchObject({ ausstehend: 1 });
    expect(await countFruehereKopplung(NEU)).toBe(0);
  });

  it('löscht beim Verwerfen nie ein passendes Konto, auch nicht nach der Übernahme', async () => {
    await confirmGeraetKonto(ALT, geraet());
    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4 }));
    // Ein alter Tab reiht genau zwischen Übernahme und Löschen ein.
    const echt = queue.rebindQueueKonten;
    const spy = vi.spyOn(queue, 'rebindQueueKonten').mockImplementation(async (von, nach) => {
      const n = await echt(von, nach);
      await schreibaktionEinreihen(ALT, 7, sichtung('dazwischen'));
      return n;
    });
    await schreibaktionEinreihen(ALT, 7, sichtung('vorher'));

    expect(await discardFruehereKopplung(NEU)).toBe(0);
    spy.mockRestore();

    expect(await queueZaehlerLaden(ALT, 7)).toMatchObject({ ausstehend: 1 });
    expect(await queueZaehlerLaden(NEU, 7)).toMatchObject({ ausstehend: 1 });
  });

  it.each([
    ['andere Stelle', { stelle_id: 5 }],
    ['anderer Einsatz', { einsatz_id: 8 }],
    ['andere Ansicht', { ansicht: 'uhs-laptop' as const }],
  ])('übernimmt bei %s nichts und zählt die Einträge als frühere Kopplung', async (_, teil) => {
    await confirmGeraetKonto(ALT, geraet());
    await schreibaktionEinreihen(ALT, 7, sichtung('s-1'));

    await confirmGeraetKonto(NEU, geraet(teil));

    expect(await queueZaehlerLaden(NEU)).toMatchObject({ ausstehend: 0 });
    expect(await countFruehereKopplung(NEU)).toBe(1);
    expect(loadGeraetKonten().map((k) => k.benutzer_id)).toEqual([NEU, ALT]);
  });

  it('übernimmt nie Zeilen einer Person, die vorher an diesem Browser angemeldet war', async () => {
    await schreibaktionEinreihen(PERSON, 7, sichtung('person-1'));
    await confirmGeraetKonto(NEU, geraet());

    expect(await queueZaehlerLaden(PERSON, 7)).toMatchObject({ ausstehend: 1 });
    expect(await queueZaehlerLaden(NEU, 7)).toMatchObject({ ausstehend: 0 });
    expect(await countFruehereKopplung(NEU)).toBe(0);
    expect(await countFruehereKopplung(null)).toBe(0);
  });

  it('ohne Sitzung zählt jede gemerkte Kopplung, auch die gerade beendete', async () => {
    await confirmGeraetKonto(ALT, geraet());
    await schreibaktionEinreihen(ALT, 7, sichtung('s-1'));
    await queueEinreihen(ALT, 7, { typ: 'meldung', inhalt: 'x' });
    expect(await countFruehereKopplung(null)).toBe(2);
  });

  it('verwirft nur Zeilen früherer Gerätekonten und behält deren Kennung', async () => {
    await confirmGeraetKonto(ALT, geraet());
    await schreibaktionEinreihen(ALT, 7, sichtung('s-1'));
    await schreibaktionEinreihen(PERSON, 7, sichtung('person-1'));
    await confirmGeraetKonto(NEU, geraet({ stelle_id: 5 }));
    await schreibaktionEinreihen(NEU, 7, sichtung('neu-1'));

    expect(await discardFruehereKopplung(NEU)).toBe(1);

    const platte = (await rohLesen('lifeline-offline', 'schreibaktionen')) as {
      benutzer_id: number;
    }[];
    expect(platte.map((z) => z.benutzer_id).sort()).toEqual([PERSON, NEU].sort());
    expect(await countFruehereKopplung(NEU)).toBe(0);
    // Ein später Eintrag des alten Kontos bleibt sichtbar.
    await schreibaktionEinreihen(ALT, 7, sichtung('spaet-1'));
    expect(await countFruehereKopplung(NEU)).toBe(1);
  });

  it('übersteht einen unlesbaren Speicherstand', async () => {
    localStorage.setItem('lifeline-hub.geraet-konten', '{kaputt');
    expect(loadGeraetKonten()).toEqual([]);
    await confirmGeraetKonto(NEU, geraet());
    expect(loadGeraetKonten().map((k) => k.benutzer_id)).toEqual([NEU]);
  });

  it('behält jedes Konto mit Zeilen, auch über zehn Kopplungen hinaus', async () => {
    await confirmGeraetKonto(100, geraet({ stelle_id: 100 }));
    await schreibaktionEinreihen(100, 7, sichtung('aeltestes'));
    for (let id = 101; id <= 112; id++) {
      await confirmGeraetKonto(id, geraet({ stelle_id: id }));
      await schreibaktionEinreihen(id, 7, sichtung(`k-${id}`));
    }
    await confirmGeraetKonto(NEU, geraet({ stelle_id: 999 }));
    expect(await countFruehereKopplung(NEU)).toBe(13);
    expect(loadGeraetKonten().map((k) => k.benutzer_id)).toContain(100);
  });
});

describe('Gerätekonten an die Instanz gebunden (LLH-2205)', () => {
  const EIGEN = 'a'.repeat(32);
  const FREMD = 'f'.repeat(32);

  it('merkt die Kennung und übernimmt kein Konto einer anderen Instanz', async () => {
    await confirmGeraetKonto(ALT, geraet(), FREMD);
    await schreibaktionEinreihen(ALT, 7, sichtung('fremd-1'), FREMD);

    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4 }), EIGEN);

    expect(loadGeraetKonten().map((k) => [k.benutzer_id, k.instanz])).toEqual([
      [NEU, EIGEN],
      [ALT, FREMD],
    ]);
    expect(await schreibaktionenLaden(NEU, 7, EIGEN)).toEqual([]);
    expect(await schreibaktionenLaden(ALT, 7, FREMD)).toHaveLength(1);
    // „Kopplung beendet“ zählt weiter alle gemerkten Konten.
    expect(await countFruehereKopplung(NEU)).toBe(1);
  });

  it('übernimmt ein Konto ohne Kennung (vor dem Update) samt Zeilen', async () => {
    await confirmGeraetKonto(ALT, geraet());
    await schreibaktionEinreihen(ALT, 7, sichtung('alt-1'));

    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4 }), EIGEN);

    const offen = await schreibaktionenLaden(NEU, 7, EIGEN);
    expect(offen.map((z) => z.aktion)).toEqual([sichtung('alt-1')]);
    expect(offen[0].instanz).toBe(EIGEN);
  });

  it('ein Altkonto übernimmt nur Zeilen ohne Kennung, nie die einer Person dieser Instanz', async () => {
    // Gerätekonto 9 von vor dem Update; dieselbe ID gehört an dieser Instanz einer Person.
    await confirmGeraetKonto(9, geraet());
    await schreibaktionEinreihen(9, 7, sichtung('person-9'), EIGEN);
    await schreibaktionEinreihen(9, 7, sichtung('alt-9'));

    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4 }), EIGEN);

    expect((await schreibaktionenLaden(NEU, 7, EIGEN)).map((z) => z.aktion)).toEqual([
      sichtung('alt-9'),
    ]);
    expect((await schreibaktionenLaden(9, 7, EIGEN)).map((z) => z.aktion)).toEqual([
      sichtung('person-9'),
    ]);
  });

  it('verwirft nie Zeilen einer Person dieser Instanz mit der ID eines fremden Kontos', async () => {
    await confirmGeraetKonto(9, geraet(), FREMD);
    await schreibaktionEinreihen(9, 7, sichtung('person-9'), EIGEN);

    await confirmGeraetKonto(NEU, geraet({ stelle_id: 5 }), EIGEN);
    setzeSpeicherKennung(EIGEN);

    expect(await countFruehereKopplung(NEU)).toBe(0);
    expect(await discardFruehereKopplung(NEU)).toBe(0);
    expect(await schreibaktionenLaden(9, 7, EIGEN)).toHaveLength(1);
  });

  it('zählt und verwirft je Konto nur Zeilen seiner Kennung, beim Altkonto nur ohne Kennung', async () => {
    await confirmGeraetKonto(9, geraet(), FREMD);
    await schreibaktionEinreihen(9, 7, sichtung('fremd-9'), FREMD);
    await schreibaktionEinreihen(9, 7, sichtung('person-9'), EIGEN);
    await confirmGeraetKonto(8, geraet());
    await schreibaktionEinreihen(8, 7, sichtung('alt-8'));
    await schreibaktionEinreihen(8, 7, sichtung('person-8'), EIGEN);

    await confirmGeraetKonto(NEU, geraet({ stelle_id: 5 }), EIGEN);
    setzeSpeicherKennung(EIGEN);

    expect(await countFruehereKopplung(NEU)).toBe(2);
    expect(await countFruehereKopplung(null)).toBe(2);
    expect(await discardFruehereKopplung(NEU)).toBe(2);
    expect(await schreibaktionenLaden(9, 7, FREMD)).toEqual([]);
    expect(await schreibaktionenLaden(8, 7)).toEqual([]);
    expect(await schreibaktionenLaden(9, 7, EIGEN)).toHaveLength(1);
    expect(await schreibaktionenLaden(8, 7, EIGEN)).toHaveLength(1);
  });
});

describe('Gerätekonten mit Speicherkennung je Konto (LLH-2378)', () => {
  const K_ALT = 'b'.repeat(32);
  const K_NEU = 'c'.repeat(32);
  const INSTANZ = 'instanzweit-eigen';
  const ANDERE = 'instanzweit-fremd';

  it('ein neues Gerätekonto derselben Instanz übernimmt Vorgemerktes trotz anderer Kennung', async () => {
    await confirmGeraetKonto(ALT, geraet(), K_ALT, INSTANZ);
    await schreibaktionEinreihen(ALT, 7, sichtung('sk2'), K_ALT);

    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4 }), K_NEU, INSTANZ);

    const offen = await schreibaktionenLaden(NEU, 7, K_NEU);
    expect(offen.map((z) => z.aktion)).toEqual([sichtung('sk2')]);
    expect(await schreibaktionenLaden(ALT, 7, K_ALT)).toEqual([]);
  });

  it('ein Gerätekonto einer anderen Instanz gibt nichts ab', async () => {
    await confirmGeraetKonto(ALT, geraet(), K_ALT, ANDERE);
    await schreibaktionEinreihen(ALT, 7, sichtung('fremd'), K_ALT);

    await confirmGeraetKonto(NEU, geraet({ kopplung_id: 4 }), K_NEU, INSTANZ);

    expect(await schreibaktionenLaden(NEU, 7, K_NEU)).toEqual([]);
    expect(await schreibaktionenLaden(ALT, 7, K_ALT)).toHaveLength(1);
  });
});
