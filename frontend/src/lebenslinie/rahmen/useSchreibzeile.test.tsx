import { act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { useRef } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { EinsatzAnzeige } from '../../api/types';
import { modulRecht } from '../../einsatz/rechte';
import { entwuerfeLaden, entwuerfeLeerenFuerTests } from '../../etb/entwuerfe/entwurfStore';
import { benutzerFixture, einsatzFixture, freigabenFixture } from '../../test/fixtures';
import { rechteFuer } from '../../test/rechte';
import { server } from '../../test/server';
import { renderMitProviders } from '../../test/utils';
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
