import { describe, expect, it } from 'vitest';
import { DEFAULT_KONVENTIONEN, type AnzeigeKonventionen } from '../../anzeige/format';
import type { EtbEintragAnzeige } from '../../api/types';
import { abgelehnt, eintrag, system, vorgemerkt } from './etbFixture';
import {
  buildPosten,
  buildVorgemerkt,
  findMerkbarBis,
  findUngelesenAb,
  keyVon,
  tagesKopf,
  zeitText,
} from './etbPosten';

const KONV: AnzeigeKonventionen = { ...DEFAULT_KONVENTIONEN, zeitzone: 'Europe/Berlin' };
/** Wie der Server: neueste zuerst. */
const vomServer = (...folge: EtbEintragAnzeige[]) => [...folge].reverse();
const posten = (
  eintraege: EtbEintragAnzeige[],
  teil: Partial<Parameters<typeof buildPosten>[1]> = {},
) => buildPosten(eintraege, { ordnung: 'nr', konventionen: KONV, ...teil });
const nummern = (liste: ReturnType<typeof posten>) =>
  liste.map((p) =>
    p.art === 'buendel'
      ? p.zeilen.map((z) => z.eintrag.lfd_nr)
      : p.art === 'eintrag' && p.eintrag.lfd_nr,
  );

describe('keyVon', () => {
  it('bleibt derselbe, wenn Vorgemerktes gesendet ist', () => {
    const [vorher] = buildVorgemerkt([], { ausstehend: [vorgemerkt(5, 'abc')], abgelehnt: [] });
    const [nachher] = posten([eintrag(190, { client_id: 'abc' })]);
    expect(keyVon(nachher)).toBe(keyVon(vorher));
  });

  it('nimmt ohne client_id die Kennung, für Gesendetes und Vorgemerktes getrennt', () => {
    const [gesendet] = posten([system(5)]);
    const [wartend] = buildVorgemerkt([], {
      ausstehend: [vorgemerkt(5, undefined)],
      abgelehnt: [],
    });
    expect(keyVon(gesendet)).not.toBe(keyVon(wartend));
  });

  it('behält das Bündel, wenn unten einer dazukommt', () => {
    const drei = [system(1), system(2), system(3)];
    const [vorher] = posten(vomServer(...drei));
    const [nachher] = posten(vomServer(...drei, system(4)));
    expect(keyVon(nachher)).toBe(keyVon(vorher));
  });

  it('nennt das Bündel wie seinen ältesten Eintrag: Aus dreien wird nichts Neues', () => {
    const [einzeln] = posten(vomServer(system(1), system(2)));
    const [buendel] = posten(vomServer(system(1), system(2), system(3)));
    expect(keyVon(buendel)).toBe(keyVon(einzeln));
  });
});

describe('buildPosten', () => {
  it('stellt das Älteste nach oben und ordnet sonst nichts um', () => {
    // Nummer 2 liegt nach Ereigniszeit vor 1: Der Server hat entschieden.
    const liste = vomServer(
      eintrag(1),
      eintrag(2, { ereigniszeit: '2026-01-01 09:00:00' }),
      eintrag(3),
    );
    expect(nummern(posten(liste))).toEqual([1, 2, 3]);
  });

  it('bündelt Systemeinträge erst ab drei', () => {
    expect(nummern(posten(vomServer(system(1), system(2), eintrag(3))))).toEqual([1, 2, 3]);
    expect(nummern(posten(vomServer(system(1), system(2), system(3), eintrag(4))))).toEqual([
      [1, 2, 3],
      4,
    ]);
  });

  it('bündelt nicht über den Tag hinaus', () => {
    const spaet = { ereigniszeit: '2026-01-02 11:00:00', received_at: '2026-01-02 11:00:00' };
    expect(
      nummern(posten(vomServer(system(1), system(2), system(3, spaet), system(4, spaet)))),
    ).toEqual([1, 2, 3, 4]);
  });

  it('bricht das Bündel an der Lesemarke und um ein Sprungziel', () => {
    const sechs = vomServer(...[1, 2, 3, 4, 5, 6].map((nr) => system(nr)));
    expect(nummern(posten(sechs, { brichtNach: 3 }))).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
    expect(nummern(posten(sechs, { einzeln: new Set([4]) }))).toEqual([[1, 2, 3], 4, 5, 6]);
  });

  it('bündelt nicht, wo jemand Systemeinträge sucht', () => {
    const drei = vomServer(system(1), system(2), system(3));
    expect(nummern(posten(drei, { ohneBuendel: true }))).toEqual([1, 2, 3]);
  });
});

describe('buildVorgemerkt', () => {
  it('stellt Abgelehntes zuletzt, sonst das Älteste zuerst', () => {
    const liste = buildVorgemerkt([], {
      ausstehend: [vorgemerkt(1, 'a'), vorgemerkt(2, 'b')],
      abgelehnt: [abgelehnt(3, 'c')],
    });
    expect(liste.map(keyVon)).toEqual(['a', 'b', 'abgelehnt-3']);
    expect(liste.map((z) => z.art)).toEqual(['ausstehend', 'ausstehend', 'abgelehnt']);
  });

  it('lässt weg, was schon als gesendet dasteht', () => {
    expect(
      buildVorgemerkt([eintrag(9, { client_id: 'a' })], {
        ausstehend: [vorgemerkt(1, 'a')],
        abgelehnt: [],
      }),
    ).toEqual([]);
  });

  it('zeigt Abgelehntes auch, wenn seine Kennung schon im Buch steht, als eigene Zeile', () => {
    const buch = eintrag(9, { client_id: 'a' });
    const [zeile] = buildVorgemerkt([buch], { ausstehend: [], abgelehnt: [abgelehnt(1, 'a')] });
    expect(zeile).toMatchObject({ art: 'abgelehnt', puffer: { id: 1 } });
    expect(keyVon(zeile)).not.toBe(keyVon(posten([buch])[0]));
  });
});

describe('findUngelesenAb', () => {
  const marke = { gesichtet_lfd_nr: 2, gesichtet_at: '2026-01-01 11:00:00', neue_anzahl: 2 };
  const istNeu = (e: EtbEintragAnzeige) => e.lfd_nr > 2 && e.erfasser_id !== 1;

  it('nennt den ersten fremden nach der Marke', () => {
    const liste = posten(vomServer(eintrag(2), eintrag(3, { erfasser_id: 1 }), eintrag(4)));
    expect(findUngelesenAb(liste, istNeu, { marke, hasAeltere: true })).toBe('c-4');
  });

  it('schweigt, wenn die Marke über dem Fenster liegt: Die Linie stünde falsch', () => {
    const liste = posten(vomServer(eintrag(5), eintrag(6)));
    expect(findUngelesenAb(liste, istNeu, { marke, hasAeltere: true })).toBeNull();
    expect(findUngelesenAb(liste, istNeu, { marke, hasAeltere: false })).toBe('c-5');
  });
});

describe('findMerkbarBis', () => {
  const marke = { gesichtet_lfd_nr: 2, neue_anzahl: 4, hoechste_lfd_nr: 6 };
  const istNeu = (e: EtbEintragAnzeige) => e.lfd_nr > 2 && e.erfasser_id !== 1;
  const folge = posten(vomServer(eintrag(3), system(4), system(5), system(6)));

  it('ohne Wartendes bis zum Höchststand', () => {
    expect(findMerkbarBis(marke, [], istNeu)).toBe(6);
    expect(findMerkbarBis({ ...marke, gesichtet_lfd_nr: undefined }, [], istNeu)).toBe(6);
  });

  it('bis vor das Erste, das wartet, auch in einem Bündel', () => {
    expect(nummern(folge)).toEqual([3, [4, 5, 6]]);
    expect(findMerkbarBis(marke, folge.slice(1), istNeu)).toBe(3);
  });

  it('nichts, wenn alles Neue wartet, auch nach einem eigenen Eintrag', () => {
    expect(findMerkbarBis(marke, folge, istNeu)).toBeNull();
    const wartet = posten([eintrag(4)]);
    expect(
      findMerkbarBis({ ...marke, neue_anzahl: 1, hoechste_lfd_nr: 4 }, wartet, istNeu),
    ).toBeNull();
  });
});

describe('tagesKopf und zeitText', () => {
  // 23:30 UTC ist in Berlin schon der nächste Tag.
  const nachts = eintrag(7, {
    ereigniszeit: '2026-01-01 21:30:00',
    received_at: '2026-01-01 23:30:00',
  });

  it('nennt den Tag in der Zone der Anzeige', () => {
    expect(tagesKopf(posten([nachts])[0], 'nr', KONV)).toBe('Freitag, 2. Januar 2026');
  });

  it('nimmt nach Zeit den Tag des Ereignisses, nach Nummer den des Eintragens', () => {
    expect(tagesKopf(posten([nachts])[0], 'zeit', KONV)).toBe('Donnerstag, 1. Januar 2026');
  });

  it('nennt an der Zeit den Tag, wenn sie nicht zum Kopf gehört', () => {
    expect(zeitText(nachts, 'zeit', { ...KONV, zeitdarstellung: 'taktisch' })).toBe('2230');
    expect(zeitText(nachts, 'nr', { ...KONV, zeitdarstellung: 'taktisch' })).toBe('012230jan26');
    expect(zeitText(nachts, 'nr', { ...KONV, zeitdarstellung: 'datum_uhrzeit' })).toBe('Do 22:30');
  });
});
