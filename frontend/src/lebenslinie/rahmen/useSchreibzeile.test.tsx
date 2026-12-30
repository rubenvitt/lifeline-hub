import { act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EinsatzAnzeige } from '../../api/types';
import { modulRecht } from '../../einsatz/rechte';
import { entwuerfeLaden, entwuerfeLeerenFuerTests } from '../../etb/entwuerfe/entwurfStore';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { queueLaden } from '../../offline/queue';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { QuittungProvider } from '../bausteine';
import { useAblehnungen } from './useAblehnungen';
import { useSchreibzeile, type SchreibFeld, type ZeitRoh } from './useSchreibzeile';

type Zeile = ReturnType<typeof useSchreibzeile>;

let gesendet: Record<string, unknown>[];
let zeile: Zeile;

function Probe({ einsatz, onZeile }: { einsatz: EinsatzAnzeige; onZeile: (z: Zeile) => void }) {
  const zeitRest = useRef<ZeitRoh | null>(null);
  const felder = useRef<Partial<Record<SchreibFeld, HTMLInputElement>>>({});
  onZeile(
    useSchreibzeile({
      einsatz,
      ablehnungen: useAblehnungen(),
      zeitRest,
      felder,
      isFokusFrei: () => true,
      onEingetragen: () => undefined,
    }),
  );
  return null;
}

beforeEach(async () => {
  localStorage.clear();
  await entwuerfeLeerenFuerTests();
  gesendet = [];
  server.use(
    http.get('/api/auth/me', () => HttpResponse.json(benutzerFixture())),
    http.get('/api/incidents/:id/module-access', () => HttpResponse.json(freigabenFixture())),
    http.get('/api/user-settings', () =>
      HttpResponse.json({
        eintraege: { etb_standard_rufname: JSON.stringify({ von: 'ELW 1', an: 'ELW 1' }) },
      }),
    ),
    http.post('/api/incidents/7/etb', async ({ request }) => {
      const eintrag = (await request.json()) as Record<string, unknown>;
      gesendet.push(eintrag);
      return HttpResponse.json(
        { ...eintrag, id: 900 + gesendet.length, lfd_nr: gesendet.length },
        { status: 201 },
      );
    }),
  );
});

async function renderZeile(over: Partial<EinsatzAnzeige> = {}) {
  renderMitProviders(
    <QuittungProvider>
      <Probe einsatz={einsatzFixture({ id: 7, ...over })} onZeile={(z) => (zeile = z)} />
    </QuittungProvider>,
  );
  // Mit dem eigenen Rufnamen fragt eine Meldung nur noch „Von“.
  await waitFor(() => expect([zeile.isGeladen, zeile.seiten]).toEqual([true, ['von']]));
}
/** Jeder Schritt sieht den Stand nach dem vorigen. */
const run = async (...schritte: (() => unknown)[]) => {
  for (const schritt of schritte) await act(async () => void (await schritt()));
};
const fill = () =>
  run(
    () => zeile.changeSeite('von', 'EA Nord'),
    () => zeile.changeText('Pumpe läuft'),
  );
const submit = async (zahl = 1) => {
  await run(() => zeile.submit());
  await waitFor(() => expect(gesendet).toHaveLength(zahl));
};
const MITARBEIT = { meine_rolle: 'mitarbeit', meine_rechte: rechteFuer('mitarbeit') } as const;

describe('„Dazu“ im gesendeten Eintrag', () => {
  it('trägt Meldeweg, Veranlassung und den ausgeschalteten Meldungseingang', async () => {
    await renderZeile();
    await fill();
    await run(
      () => zeile.changeMeldeweg('telefon'),
      () => zeile.changeVeranlassung(' EA Nord fragt nach '),
      () => zeile.changeEingang(false),
    );
    expect(zeile.dazu).toMatchObject({
      meldeweg: 'telefon',
      veranlassung: ' EA Nord fragt nach ',
      eingang: { isMoeglich: true, isAn: false, isVorgabe: false },
    });
    const [entwurf] = await entwuerfeLaden(1, 7);
    expect(entwurf).toMatchObject({ meldeweg: 'telefon', nur_protokollieren: true });
    await submit();
    expect(gesendet[0]).toMatchObject({
      meldeweg: 'telefon',
      veranlassung: expect.stringMatching(/^\s*EA Nord fragt nach\s*$/),
      in_meldungseingang: false,
    });
  });

  it('sendet ohne Anfassen die Vorgabe: von außen in den Eingang, eigene Vermerke nicht', async () => {
    await renderZeile();
    await fill();
    expect(zeile.dazu).toEqual({
      meldeweg: undefined,
      veranlassung: '',
      eingang: { isMoeglich: true, isAn: true, isVorgabe: true, gesperrt: undefined },
      gesetzt: [],
    });
    await submit();
    expect(gesendet[0]).toMatchObject({ in_meldungseingang: true });
    expect(gesendet[0].meldeweg ?? null).toBeNull();
    expect(gesendet[0].veranlassung ?? null).toBeNull();

    await run(
      () => zeile.changeTyp('lage'),
      () => zeile.changeText('Pegel fällt'),
    );
    expect(zeile.dazu.eingang).toMatchObject({ isAn: false, isVorgabe: true });
    await submit(2);
    expect(gesendet[1]).toMatchObject({ typ: 'lage', in_meldungseingang: false });
  });

  it('steht nach dem Senden wieder auf der Vorgabe', async () => {
    await renderZeile();
    await fill();
    await run(
      () => zeile.changeMeldeweg('funk'),
      () => zeile.changeEingang(false),
    );
    await submit();
    expect(zeile.dazu).toMatchObject({
      meldeweg: undefined,
      eingang: { isAn: true, isVorgabe: true },
      gesetzt: [],
    });
  });

  it('ein Wechsel der Art ändert die Vorgabe, nicht die eigene Wahl', async () => {
    await renderZeile();
    expect(zeile.dazu.eingang.isAn).toBe(true);
    await run(() => zeile.changeTyp('lage'));
    expect(zeile.dazu.eingang).toMatchObject({ isAn: false, isVorgabe: true });
    await run(() => zeile.changeEingang(true));
    await run(() => zeile.changeTyp('meldung'));
    await run(() => zeile.changeTyp('lage'));
    expect(zeile.dazu.eingang).toMatchObject({ isAn: true, isVorgabe: false });
    // Eine Anordnung kennt keinen Eingang; die Wahl wartet auf die nächste Art, die ihn hat.
    await run(() => zeile.changeTyp('anordnung'));
    expect(zeile.dazu.eingang).toMatchObject({ isMoeglich: false, isAn: false });
    expect(zeile.dazu.gesetzt).toEqual([]);
    await run(() => zeile.changeTyp('meldung'));
    expect(zeile.dazu.gesetzt).toEqual(['eingang']);
  });

  it('nimmt den Meldeweg wieder weg', async () => {
    await renderZeile();
    await run(() => zeile.changeMeldeweg('funk'));
    expect(zeile.dazu.gesetzt).toEqual(['meldeweg']);
    await run(() => zeile.changeMeldeweg(undefined));
    expect(zeile.dazu.gesetzt).toEqual([]);
  });

  it('eine Veranlassung über 500 Zeichen bleibt stehen und hält das Senden an ihrem Feld an', async () => {
    await renderZeile();
    await fill();
    await run(() => zeile.changeVeranlassung('x'.repeat(501)));
    await run(() => zeile.submit());
    expect(zeile.fehler).toMatchObject({
      feld: 'veranlassung',
      text: expect.stringContaining('Veranlassung ist zu lang'),
    });
    expect(zeile.dazu.veranlassung).toHaveLength(501);
    expect(gesendet).toEqual([]);
    await run(() => zeile.changeVeranlassung('x'.repeat(500)));
    await submit();
    expect(gesendet[0].veranlassung).toHaveLength(500);
  });
});

describe('Meldungseingang ohne Recht', () => {
  it('Mitarbeit hat ihn bei der Meldung, bei der Lage nicht', async () => {
    await renderZeile(MITARBEIT);
    expect(zeile.typen).toEqual(['meldung', 'lage']);
    expect(zeile.dazu.eingang).toMatchObject({ isMoeglich: true, gesperrt: undefined });
    await run(() => zeile.changeTyp('lage'));
    expect(zeile.dazu.eingang).toMatchObject({ isMoeglich: false, isAn: false });
  });

  it('mit gesperrtem Modul steht er aus, mit dem Grund, auch gegen die eigene Wahl', async () => {
    server.use(
      http.get('/api/incidents/:id/module-access', () =>
        HttpResponse.json(freigabenFixture({ meldungen: { zugriff: false } })),
      ),
    );
    await renderZeile();
    await fill();
    await run(() => zeile.changeEingang(true));
    await waitFor(() =>
      expect(zeile.dazu.eingang).toMatchObject({
        isAn: false,
        gesperrt: 'Modul Meldungen gesperrt',
      }),
    );
    await submit();
    expect(gesendet[0]).toMatchObject({ in_meldungseingang: false });
  });

  it('ohne Erfassungsrecht in den Meldungen steht er aus', async () => {
    await renderZeile({
      meine_rechte: rechteFuer('fuehrungspersonal').filter(
        (r) => r !== modulRecht('meldungen', 'write') && r !== modulRecht('meldungen', 'record'),
      ),
    });
    expect(zeile.dazu.eingang).toMatchObject({ isAn: false, gesperrt: 'Keine Berechtigung' });
  });
});

describe('Dateien', () => {
  const datei = (name: string, groesse = 3) => {
    const f = new File(['abc'], name, { type: 'image/jpeg', lastModified: 1 });
    Object.defineProperty(f, 'size', { value: groesse });
    return f;
  };
  const namen = () => zeile.dateien.liste.map((d) => d.name);
  let hochgeladen: number;
  /** Was der Server auf die wievielte Datei antwortet; ohne Angabe nimmt er sie an. */
  let antworteDatei: (nr: number) => Response | undefined;

  beforeEach(() => {
    hochgeladen = 0;
    antworteDatei = () => undefined;
    server.use(
      http.post('/api/incidents/7/etb/attachments', () => {
        hochgeladen += 1;
        return (
          antworteDatei(hochgeladen) ??
          HttpResponse.json([{ id: 40 + hochgeladen, dateiname: 'x' }], { status: 201 })
        );
      }),
    );
  });
  afterEach(() => act(() => setzeOnline(true)));
  /** Wartet nicht auf die Antwort: Die Zeile steht vorher schon auf dem nächsten Entwurf. */
  const pressSenden = () => run(() => void zeile.submit());
  const submit = async (zahl = 1) => {
    await pressSenden();
    await waitFor(() => expect(gesendet).toHaveLength(zahl));
  };

  it('lädt sie hoch und trägt dann ein, mit ihren Nummern in der Reihenfolge der Wahl', async () => {
    await renderZeile();
    await fill();
    await run(() => zeile.dateien.add([datei('a.jpg'), datei('b.jpg')]));
    expect(zeile.dazu.gesetzt).toEqual(['dateien']);
    expect(zeile.tastenText).toBe('Eintragen');
    await submit();
    expect(gesendet[0]).toMatchObject({ inhalt: 'Pumpe läuft', anhang_ids: [41, 42] });
    expect(namen()).toEqual([]);
    await fill();
    await submit(2);
    expect(gesendet[1]).not.toHaveProperty('anhang_ids');
  });

  it('nimmt höchstens zehn, keine über 25 MiB und keine doppelt, der Grund steht dort', async () => {
    await renderZeile();
    await run(() => zeile.dateien.add([datei('gross.jpg', 25 * 1024 * 1024 + 1), datei('a.jpg')]));
    expect(namen()).toEqual(['a.jpg']);
    expect(zeile.dateien.grund).toBe('gross.jpg ist zu groß (25 MiB erlaubt)');
    expect(zeile.dateien.isErlaubt).toBe(true);
    await run(() => zeile.dateien.add([datei('a.jpg')]));
    expect(zeile.dateien.grund).toBe('a.jpg ist schon gewählt');
    const zehn = Array.from({ length: 10 }, (_, i) => datei(`${i}.jpg`));
    await run(() => zeile.dateien.add(zehn));
    expect(namen()).toHaveLength(10);
    expect(zeile.dateien.grund).toBe('9.jpg: höchstens 10 Anhänge je Eintrag');
    expect(zeile.dateien.isErlaubt).toBe(false);
    await run(() => zeile.dateien.remove(0));
    expect(namen()[0]).toBe('0.jpg');
    expect(zeile.dateien).toMatchObject({ isErlaubt: true, grund: null });
  });

  it('eine Datei allein hält den Entwurf, ohne sie ist er wieder leer', async () => {
    await renderZeile();
    await run(() => zeile.dateien.add([datei('a.jpg')]));
    expect(zeile.stand).toBe('begonnen');
    expect(await entwuerfeLaden(1, 7)).toHaveLength(1);
    await run(() => zeile.dateien.clear());
    expect(zeile.stand).toBe('leer');
    await waitFor(async () => expect(await entwuerfeLaden(1, 7)).toEqual([]));
  });

  it('am Spiegel gesperrt, mit dem Grund', async () => {
    await renderZeile({ spiegel: { gegenstelle: 'Hub Kreis' } as EinsatzAnzeige['spiegel'] });
    expect(zeile.dateien).toMatchObject({ isErlaubt: false, grund: 'Spiegel von Hub Kreis' });
    await run(() => zeile.dateien.add([datei('a.jpg')]));
    expect(namen()).toEqual([]);
  });

  it('gewählt und das Netz ist weg: hält an und sagt es, ohne sie geht der Text hinaus', async () => {
    await renderZeile();
    await fill();
    await run(() => zeile.dateien.add([datei('a.jpg')]));
    act(() => setzeOnline(false));
    expect(zeile.dateien).toMatchObject({ isErlaubt: false, grund: 'Braucht Netz' });
    await pressSenden();
    expect(zeile.fehler).toEqual({
      feld: 'dateien',
      text: 'Ohne Netz geht der Eintrag nicht mit seiner Datei hinaus',
    });
    await pressSenden();
    expect([gesendet, hochgeladen, await queueLaden(1, 7)]).toEqual([[], 0, []]);
    expect([zeile.inhalt, namen()]).toEqual(['Pumpe läuft', ['a.jpg']]);
    act(() => setzeOnline(true));
    expect(zeile.fehler).toBeNull();
    act(() => setzeOnline(false));
    await run(() => zeile.dateien.remove(0));
    expect(zeile.fehler).toBeNull();
    act(() => setzeOnline(true));
    await submit();
    expect(gesendet[0]).not.toHaveProperty('anhang_ids');
  });

  it('kommt eine nicht hoch, geht nichts hinaus; Text und Dateien bleiben, der nächste Versuch lädt nur sie', async () => {
    antworteDatei = (nr) => (nr === 2 ? HttpResponse.error() : undefined);
    await renderZeile();
    await fill();
    await run(() => zeile.dateien.add([datei('a.jpg'), datei('b.jpg')]));
    const [vorher] = await entwuerfeLaden(1, 7);
    await pressSenden();
    await waitFor(() => expect(zeile.fehler?.text).toMatch(/^Nicht eingetragen: b\.jpg/));
    expect(zeile.stand).toBe('abgelehnt');
    expect([gesendet, await queueLaden(1, 7)]).toEqual([[], []]);
    expect([zeile.inhalt, namen()]).toEqual(['Pumpe läuft', ['a.jpg', 'b.jpg']]);
    await submit();
    expect(hochgeladen).toBe(3);
    expect(gesendet).toEqual([
      expect.objectContaining({ client_id: vorher.id, anhang_ids: [41, 43] }),
    ]);
  });

  it('angelegt, aber die Antwort blieb aus: Der zweite Versuch trägt dieselbe Kennung und lädt nichts neu', async () => {
    let versuche = 0;
    server.use(
      http.post('/api/incidents/7/etb', async ({ request }) => {
        gesendet.push((await request.json()) as Record<string, unknown>);
        versuche += 1;
        return versuche === 1
          ? HttpResponse.error()
          : HttpResponse.json({ id: 900, lfd_nr: 1 }, { status: 200 });
      }),
    );
    await renderZeile();
    await fill();
    await run(() => zeile.dateien.add([datei('a.jpg')]));
    await submit();
    await waitFor(async () => expect(await queueLaden(1, 7)).toHaveLength(1));
    act(() => void window.dispatchEvent(new Event('online')));
    await waitFor(() => expect(gesendet).toHaveLength(2));
    expect(gesendet[1].client_id).toBe(gesendet[0].client_id);
    expect(gesendet[1].anhang_ids).toEqual([41]);
    expect(hochgeladen).toBe(1);
  });

  it.each([
    [403, 'Keine Berechtigung', 1],
    [409, 'Kennung schon vergeben', 1],
    [422, 'Anhang unbekannt', 2],
  ])('abgelehnt (%i): Text und Dateien bleiben', async (status, error, uploads) => {
    let versuche = 0;
    server.use(
      http.post('/api/incidents/7/etb', async ({ request }) => {
        gesendet.push((await request.json()) as Record<string, unknown>);
        versuche += 1;
        return versuche === 1
          ? HttpResponse.json({ error }, { status })
          : HttpResponse.json({ id: 900, lfd_nr: 1 }, { status: 201 });
      }),
    );
    await renderZeile();
    await fill();
    await run(() => zeile.dateien.add([datei('a.jpg')]));
    await submit();
    await waitFor(() => expect(zeile.fehler?.text).toBe(`Nicht eingetragen: ${error}`));
    expect([zeile.inhalt, namen()]).toEqual(['Pumpe läuft', ['a.jpg']]);
    await submit(2);
    expect(gesendet[1].anhang_ids).toHaveLength(1);
    // Liegt es womöglich an der Datei, lädt sie neu hoch.
    expect(hochgeladen).toBe(uploads);
    expect(gesendet[1].client_id === gesendet[0].client_id).toBe(status !== 409);
  });

  it('das Netz fällt weg, während sie hochlädt: nichts geht hinaus, auch nicht vorgemerkt', async () => {
    antworteDatei = () => {
      setzeOnline(false);
      return HttpResponse.error();
    };
    await renderZeile();
    await fill();
    await run(() => zeile.dateien.add([datei('a.jpg')]));
    await pressSenden();
    await waitFor(() => expect(zeile.stand).toBe('abgelehnt'));
    expect([gesendet, await queueLaden(1, 7)]).toEqual([[], []]);
    expect(namen()).toEqual(['a.jpg']);
  });
});
