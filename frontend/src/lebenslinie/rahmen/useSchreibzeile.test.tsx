import { act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EinsatzAnzeige, EtbEintragAnzeige } from '../../api/types';
import { modulRecht } from '../../einsatz/rechte';
import { entwuerfeLaden, entwuerfeLeerenFuerTests } from '../../etb/entwuerfe/entwurfStore';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { queueLaden, queueLeerenFuerTests } from '../../offline/queue';
import { renderMitProviders, setzeOnline } from '../../test/utils';
import { QuittungProvider } from '../bausteine';
import { useAblehnungen } from './useAblehnungen';
import { useSchreibzeile, type SchreibFeld, type ZeitRoh } from './useSchreibzeile';

type Zeile = ReturnType<typeof useSchreibzeile>;

let gesendet: Record<string, unknown>[];
let zeile: Zeile;

function Probe({ einsatz, onZeile }: { einsatz: EinsatzAnzeige; onZeile: (z: Zeile) => void }) {
  const zeitRest = useRef<ZeitRoh>({});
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
  await queueLeerenFuerTests();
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
  const ansicht = renderMitProviders(
    <QuittungProvider>
      <Probe einsatz={einsatzFixture({ id: 7, ...over })} onZeile={(z) => (zeile = z)} />
    </QuittungProvider>,
  );
  // Mit dem eigenen Rufnamen fragt eine Meldung nur noch „Von“.
  await waitFor(() => expect(zeile.isGeladen).toBe(true));
  if (zeile.stand === 'leer' && !zeile.berichtigt)
    await waitFor(() => expect(zeile.seiten).toEqual(['von']));
  return ansicht;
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

const EINTRAG = {
  id: 910,
  lfd_nr: 184,
  typ: 'meldung',
  inhalt: 'Pegel 3,20 m',
  von: 'EA Nord',
  an: 'ELW 2',
  meldeweg: 'funk',
  erfasser_id: 1,
} as EtbEintragAnzeige;
const correct = (eintrag = EINTRAG) => run(() => zeile.open({ berichtigt: eintrag }));
/** Den ersten Versuch lehnt der Server ab, danach nimmt er an. Ohne Anmeldung oder Antwort (`null`) nie. */
const answer = (status: number | null, error = 'Nein') => {
  let versuche = 0;
  server.use(
    http.post('/api/incidents/7/etb', async ({ request }) => {
      const eintrag = (await request.json()) as Record<string, unknown>;
      gesendet.push(eintrag);
      versuche += 1;
      if (versuche > 1 && status !== null && status !== 401)
        return HttpResponse.json({ ...eintrag, id: 901, lfd_nr: 1 }, { status: 201 });
      return status === null ? HttpResponse.error() : HttpResponse.json({ error }, { status });
    }),
  );
};
const beiseite = () => zeile.beiseite.liste.map((e) => e.text);

describe('Berichtigen', () => {
  afterEach(() => act(() => setzeOnline(true)));

  it('übernimmt Von, An, Weg und den Wortlaut und geht als Berichtigung mit Bezug hinaus', async () => {
    await renderZeile();
    await correct();
    expect(zeile.berichtigt).toEqual({ laufende_nummer: 184, isUnveraendert: true });
    expect([zeile.inhalt, zeile.seiten]).toEqual(['Pegel 3,20 m', ['von', 'an']]);
    expect(zeile.metadaten).toMatchObject({ von: 'EA Nord', an: 'ELW 2', meldeweg: 'funk' });
    expect(zeile.zeitText).toBe('jetzt');
    expect(zeile.dazu.eingang).toMatchObject({ isMoeglich: false, isAn: false });
    await run(() => zeile.changeText('Pegel 3,40 m'));
    expect(zeile.berichtigt?.isUnveraendert).toBe(false);
    const [entwurf] = await entwuerfeLaden(1, 7);
    await submit();
    expect(gesendet[0]).toMatchObject({
      typ: 'berichtigung',
      berichtigt_eintrag_id: 910,
      client_id: entwurf.id,
      inhalt: 'Pegel 3,40 m',
      von: 'EA Nord',
      an: 'ELW 2',
      meldeweg: 'funk',
      in_meldungseingang: false,
    });
    expect([zeile.berichtigt, zeile.stand]).toEqual([null, 'leer']);
    await waitFor(async () => expect(await entwuerfeLaden(1, 7)).toEqual([]));
  });

  it('unverändert geht sie nicht hinaus und sagt warum, auch nach Hin und Zurück', async () => {
    await renderZeile();
    await correct();
    await run(() => zeile.submit());
    expect(zeile.fehler).toMatchObject({ feld: 'text', text: 'Noch nichts geändert' });
    await run(
      () => zeile.changeSeite('von', 'EA Süd'),
      () => zeile.changeSeite('von', 'EA Nord'),
      () => zeile.changeText('Pegel 3,20 m '),
      () => zeile.submit(),
    );
    expect(zeile.fehler).toMatchObject({ text: 'Noch nichts geändert' });
    expect(gesendet).toEqual([]);
    await run(() => zeile.changeMeldeweg('telefon'));
    await submit();
    expect(gesendet[0]).toMatchObject({ inhalt: 'Pegel 3,20 m', meldeweg: 'telefon' });
  });

  it('kein Befehl im Text macht aus ihr eine andere Art', async () => {
    await renderZeile();
    await correct();
    await run(() => zeile.changeText('/lage Pegel fällt'));
    expect([zeile.inhalt, zeile.typen]).toEqual(['/lage Pegel fällt', []]);
    await submit();
    expect(gesendet[0]).toMatchObject({ typ: 'berichtigung', berichtigt_eintrag_id: 910 });
  });

  it('der begonnene Eintrag wartet und kommt nach dem Senden zurück, gewöhnlich wie zuvor', async () => {
    await renderZeile();
    await fill();
    const [begonnen] = await entwuerfeLaden(1, 7);
    await correct();
    expect(beiseite()).toEqual(['Pumpe läuft']);
    await run(() => zeile.changeText('Pegel 3,40 m'));
    await submit();
    expect([zeile.inhalt, zeile.metadaten.von, zeile.berichtigt]).toEqual([
      'Pumpe läuft',
      'EA Nord',
      null,
    ]);
    expect(beiseite()).toEqual([]);
    await submit(2);
    expect(gesendet[1]).toMatchObject({ typ: 'meldung', client_id: begonnen.id });
    expect(gesendet[1].berichtigt_eintrag_id ?? null).toBeNull();
  });

  it('Abbrechen führt zum begonnenen Eintrag zurück, ohne ihn zu einem neuen', async () => {
    await renderZeile();
    await fill();
    await correct();
    await run(
      () => zeile.changeText('Pegel 3,40 m'),
      () => zeile.discard(),
    );
    expect([zeile.inhalt, zeile.berichtigt, beiseite()]).toEqual(['Pumpe läuft', null, []]);
    await run(() => zeile.discard());
    await correct();
    await run(() => zeile.discard());
    expect([zeile.inhalt, zeile.stand]).toEqual(['', 'leer']);
    await waitFor(async () => expect(await entwuerfeLaden(1, 7)).toEqual([]));
    expect(gesendet).toEqual([]);
  });

  it.each([
    [403, 'Keine Berechtigung'],
    [409, 'Kennung schon vergeben'],
    [422, 'Eintrag unbekannt'],
  ])('abgelehnt (%i): Berichtigung und begonnener Eintrag bleiben', async (status, error) => {
    answer(status, error);
    await renderZeile();
    await fill();
    await correct();
    await run(() => zeile.changeText('Pegel 3,40 m'));
    await submit();
    // Der begonnene steht schon wieder da und bleibt; daneben steht, was nicht ging.
    await waitFor(() =>
      expect(zeile.verweise).toMatchObject([
        { text: `Berichtigung von Nr. 184 nicht eingetragen: ${error}`, isFehler: true },
      ]),
    );
    expect(zeile.inhalt).toBe('Pumpe läuft');
    await run(() => zeile.verweise[0].onZeigen());
    expect(zeile.berichtigt).toEqual({ laufende_nummer: 184, isUnveraendert: false });
    expect([zeile.inhalt, beiseite()]).toEqual(['Pegel 3,40 m', ['Pumpe läuft']]);
    expect(await entwuerfeLaden(1, 7)).toHaveLength(2);
    await submit(2);
    expect(gesendet[1]).toMatchObject({ typ: 'berichtigung', berichtigt_eintrag_id: 910 });
    expect(gesendet[1].client_id === gesendet[0].client_id).toBe(status !== 409);
    expect(zeile.inhalt).toBe('Pumpe läuft');
  });

  it.each([
    ['die Antwort bleibt aus', () => answer(null)],
    ['die Anmeldung ist abgelaufen', () => answer(401)],
    ['ohne Netz', () => (answer(null), act(() => setzeOnline(false)))],
  ])('%s: vorgemerkt mit Bezug, der begonnene Eintrag steht wieder da', async (_, prepare) => {
    await renderZeile();
    await fill();
    await correct();
    await run(() => zeile.changeText('Pegel 3,40 m'));
    prepare();
    await run(() => void zeile.submit());
    await waitFor(async () => expect(await queueLaden(1, 7)).toHaveLength(1));
    expect((await queueLaden(1, 7))[0].eintrag).toMatchObject({
      typ: 'berichtigung',
      berichtigt_eintrag_id: 910,
      inhalt: 'Pegel 3,40 m',
    });
    expect(zeile.inhalt).toBe('Pumpe läuft');
    await waitFor(async () =>
      expect((await entwuerfeLaden(1, 7)).map((e) => e.inhalt)).toEqual(['Pumpe läuft']),
    );
  });

  it('eine unveränderte verschwindet beim Weggehen, eine geänderte liegt beiseite', async () => {
    await renderZeile();
    await correct();
    await run(() => zeile.startNeu());
    expect([zeile.berichtigt, zeile.inhalt, beiseite()]).toEqual([null, '', []]);
    await correct();
    await run(() => zeile.leaveUnveraendert());
    expect([zeile.berichtigt, beiseite()]).toEqual([null, []]);
    await correct();
    await run(
      () => zeile.changeText('Pegel 3,40 m'),
      () => zeile.leaveUnveraendert(),
    );
    expect(zeile.berichtigt).not.toBeNull();
    await run(() => zeile.startNeu());
    expect(beiseite()).toEqual(['Berichtigt Nr. 184: Pegel 3,40 m']);
    // Noch einmal „Berichtigen“ am selben Eintrag holt, was schon geschrieben ist.
    await correct();
    expect([zeile.inhalt, beiseite()]).toEqual(['Pegel 3,40 m', []]);
  });

  it('„Eintragen“ von einer Seite aus schreibt nie in eine offene Berichtigung', async () => {
    await renderZeile();
    await fill();
    await correct();
    await run(
      () => zeile.changeText('Pegel 3,40 m'),
      () => zeile.open({}),
    );
    expect([zeile.berichtigt, zeile.inhalt]).toEqual([null, 'Pumpe läuft']);
    expect(beiseite()).toEqual(['Berichtigt Nr. 184: Pegel 3,40 m']);
  });

  it('die Antwort auf den vorigen Eintrag nimmt eine eben geöffnete Berichtigung nicht weg', async () => {
    let release = () => {};
    const warten = new Promise<void>((r) => (release = r));
    server.use(
      http.post('/api/incidents/7/etb', async () => {
        await warten;
        return HttpResponse.json({ error: 'Nein' }, { status: 422 });
      }),
    );
    await renderZeile();
    await fill();
    await run(() => void zeile.submit());
    await correct();
    await act(async () => release());
    await waitFor(() => expect(zeile.verweise).toHaveLength(1));
    expect(zeile.berichtigt?.laufende_nummer).toBe(184);
  });
});

describe('Beiseite', () => {
  it('„Neuer Eintrag“ legt den begonnenen beiseite, von dort kommt er zurück; das Neuladen ändert nichts', async () => {
    const ansicht = await renderZeile();
    await fill();
    expect(zeile.stand).toBe('text');
    await run(() => zeile.startNeu());
    expect([zeile.inhalt, zeile.stand, beiseite()]).toEqual(['', 'beiseite', ['Pumpe läuft']]);
    ansicht.unmount();
    await renderZeile();
    expect([zeile.inhalt, beiseite()]).toEqual(['', ['Pumpe läuft']]);
    await run(() => zeile.changeSeite('von', 'EA Süd'));
    await run(() => zeile.changeText('Damm hält'));
    // Von Hand beiseitegelegt, kommt er nicht von selbst.
    await submit();
    expect([zeile.inhalt, beiseite()]).toEqual(['', ['Pumpe läuft']]);
    await run(() => zeile.beiseite.show(zeile.beiseite.liste[0].id));
    expect([zeile.inhalt, zeile.metadaten.von, beiseite()]).toEqual(['Pumpe läuft', 'EA Nord', []]);
  });

  it('mehrere: jeder mit Anfang und Uhrzeit; der geholte tauscht mit dem offenen', async () => {
    await renderZeile();
    for (const text of ['Erster', 'Zweiter'])
      await run(
        () => zeile.changeText(text),
        () => zeile.startNeu(),
      );
    await run(() => zeile.changeText('Dritter'));
    expect(beiseite()).toEqual(['Zweiter', 'Erster']);
    expect(zeile.beiseite.liste.every((e) => /^\d{4}$/.test(e.zeit))).toBe(true);
    await run(() => zeile.beiseite.show(zeile.beiseite.liste[1].id));
    expect([zeile.inhalt, beiseite()]).toEqual(['Erster', ['Dritter', 'Zweiter']]);
    await run(() => zeile.changeSeite('von', 'EA Nord'));
    await submit();
    // Nur wen das Holen unterbrach, der kommt von selbst zurück.
    expect([zeile.inhalt, beiseite()]).toEqual(['Dritter', ['Zweiter']]);
    await run(() => zeile.beiseite.discard(zeile.beiseite.liste[0].id));
    expect(beiseite()).toEqual([]);
    await waitFor(async () =>
      expect((await entwuerfeLaden(1, 7)).map((e) => e.inhalt)).toEqual(['Dritter']),
    );
  });

  it('eine unlesbare Zeit bleibt an ihrem Entwurf', async () => {
    await renderZeile();
    await fill();
    await run(
      () => zeile.changeZeit('abc'),
      () => zeile.startNeu(),
      () => zeile.changeZeit('xyz'),
      () => zeile.changeText('Damm hält'),
    );
    await run(() => zeile.beiseite.show(zeile.beiseite.liste[0].id));
    expect(zeile.zeitText).toBe('abc');
    await run(() => zeile.submit());
    expect(zeile.fehler).toMatchObject({ feld: 'zeit' });
    expect(gesendet).toEqual([]);
  });
});

describe('Dateien nach dem Neuladen', () => {
  const datei = (name: string) => new File(['abc'], name, { type: 'image/jpeg', lastModified: 1 });
  const add = (...namen: string[]) => run(() => zeile.dateien.add(namen.map(datei)));
  beforeEach(() => {
    server.use(
      http.post('/api/incidents/7/etb/attachments', () =>
        HttpResponse.json([{ id: 41, dateiname: 'x' }], { status: 201 }),
      ),
    );
  });

  it('stehen als fehlend da und halten das Senden an, bis sie wieder gewählt sind', async () => {
    const ansicht = await renderZeile();
    await fill();
    await add('Pegel.jpg');
    expect(zeile.dateien.fehlen).toEqual([]);
    ansicht.unmount();
    await renderZeile();
    expect([zeile.inhalt, zeile.dateien.fehlen]).toEqual(['Pumpe läuft', ['Pegel.jpg']]);
    // Auch zugeklappt zu sehen.
    expect(zeile.dazu.gesetzt).toEqual(['dateien']);
    await run(() => zeile.submit());
    expect(zeile.fehler).toMatchObject({
      feld: 'dateien',
      text: 'Nicht eingetragen: Pegel.jpg fehlt',
    });
    // Getipptes ändert daran nichts, eine andere Datei auch nicht.
    await run(() => zeile.changeText('Pumpe 2 läuft'));
    await add('Anderes.jpg');
    await run(() => zeile.submit());
    expect(gesendet).toEqual([]);
    await add('Pegel.jpg');
    expect([zeile.dateien.fehlen, zeile.fehler]).toEqual([[], null]);
    await submit();
    expect(gesendet[0].anhang_ids).toHaveLength(2);
  });

  it('oder jemand lässt sie weg; danach fehlt nach dem nächsten Neuladen nichts', async () => {
    const ansicht = await renderZeile();
    await add('a.jpg', 'b.jpg');
    ansicht.unmount();
    const zweite = await renderZeile();
    expect([zeile.stand, zeile.dateien.fehlen]).toEqual(['begonnen', ['a.jpg', 'b.jpg']]);
    await fill();
    await run(() => zeile.submit());
    expect(zeile.fehler).toMatchObject({ text: 'Nicht eingetragen: a.jpg, b.jpg fehlen' });
    await run(() => zeile.dateien.omit());
    expect([zeile.dateien.fehlen, zeile.fehler]).toEqual([[], null]);
    zweite.unmount();
    await renderZeile();
    expect(zeile.dateien.fehlen).toEqual([]);
    await submit();
    expect(gesendet[0]).not.toHaveProperty('anhang_ids');
  });

  it('gilt auch für Beiseitegelegtes und Berichtigungen', async () => {
    const ansicht = await renderZeile();
    await add('Pegel.jpg');
    await run(() => zeile.startNeu());
    await correct();
    await add('Skizze.pdf');
    expect(zeile.berichtigt?.isUnveraendert).toBe(false);
    ansicht.unmount();
    await renderZeile();
    expect([zeile.berichtigt?.laufende_nummer, zeile.dateien.fehlen]).toEqual([
      184,
      ['Skizze.pdf'],
    ]);
    await run(() => zeile.submit());
    expect(gesendet).toEqual([]);
    expect(beiseite()).toEqual(['Ohne Text']);
    await run(() => zeile.beiseite.show(zeile.beiseite.liste[0].id));
    expect(zeile.dateien.fehlen).toEqual(['Pegel.jpg']);
  });
});
