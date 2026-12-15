import { describe, expect, it } from 'vitest';
import type { Quelle } from '../api/abrufZustand';
import type { KommunikationsVerbindung } from '../api/types';
import { abschnitt, daten, einheit, fs, LEER_SKIZZE, sg, stelle } from '../test/fernmeldenetz';
import {
  baueFunkplanTabelle,
  funkplanTabelleSicht,
  lfdBuchstabe,
  type FunkplanBlock,
  type FunkplanTabellenQuellen,
} from './funkplanTabelle';
import { baueSprechgruppenplan } from './sprechgruppenplan';

const mobil = (id: number, wert = '0170 555 0101'): KommunikationsVerbindung => ({
  id,
  mittel: 'mobil',
  wert,
});

function quellen(p: Partial<FunkplanTabellenQuellen> = {}): FunkplanTabellenQuellen {
  return {
    abschnitte: daten([]),
    einheiten: daten([]),
    fahrzeuge: daten([]),
    sprechgruppen: daten([]),
    fuehrungsstelle: { zustand: 'daten', daten: null },
    stellen: daten([]),
    skizze: { zustand: 'daten', daten: LEER_SKIZZE },
    ...p,
  };
}

const bloeckeVon = (q: FunkplanTabellenQuellen) => baueFunkplanTabelle(q, 7).bloecke;
const kurz = (b: FunkplanBlock) => ({
  nummer: b.nummer,
  zeilen: b.zeilen.map((z) => `${z.lfd} ${z.stelle} ${z.rolle ?? '-'}`),
});

const FUEHRUNG = sg(1, 'TMO', 'TMO 311_F_EL');
const SAN = sg(2, 'TMO', 'TMO 311_F_SAN');
const SUCHE = sg(3, 'DMO', 'DMO 505');

describe('lfdBuchstabe', () => {
  it('zählt a … z, dann aa', () => {
    expect([0, 1, 25, 26, 27].map(lfdBuchstabe)).toEqual(['a', 'b', 'z', 'aa', 'ab']);
  });
});

describe('baueFunkplanTabelle', () => {
  it('gliedert je Sprechgruppe, TMO vor DMO, Führungsstelle leitet und steht zuerst', () => {
    const q = quellen({
      fuehrungsstelle: fs({ rufname: 'Florian Musterstadt 11-1', sprechgruppen: [FUEHRUNG] }),
      abschnitte: daten([
        abschnitt(2, { kurzbezeichnung: 'EA 2', name: 'Betreuung', sprechgruppen: [FUEHRUNG] }),
        abschnitt(1, { kurzbezeichnung: 'EA 1', name: 'Sanitätsdienst', sprechgruppen: [SAN] }),
      ]),
      einheiten: daten([
        einheit(5, { abschnitt_id: 1, funkrufname: 'Musterstadt 64-1', sprechgruppen: [SAN] }),
        einheit(6, { funkrufname: 'Rotkreuz 1/41-1', sprechgruppen: [SUCHE] }),
      ]),
    });
    const bloecke = bloeckeVon(q);
    expect(bloecke.map(kurz)).toEqual([
      { nummer: 1, zeilen: ['a fs leitet', 'b ab-2 teilnehmer'] },
      { nummer: 2, zeilen: ['a ab-1 leitet', 'b eh-5 teilnehmer'] },
      { nummer: 3, zeilen: ['a eh-6 teilnehmer'] },
    ]);
    expect(bloecke[0].zeilen[1]).toMatchObject({ name: 'EA 2 Betreuung' });
    expect(bloecke[0].zeilen[0]).toMatchObject({ rufname: 'Florian Musterstadt 11-1' });
    expect(bloecke[2]).toMatchObject({ einTeilnehmer: true, bedingung: 'DMO' });
  });

  it('leitet nur ein eindeutig oberster Abschnitt, sonst niemand', () => {
    const q = quellen({
      abschnitte: daten([
        abschnitt(1, { sprechgruppen: [SAN] }),
        abschnitt(2, { ueber_abschnitt_id: 1, sprechgruppen: [SAN] }),
        abschnitt(3, { sprechgruppen: [SUCHE] }),
        abschnitt(4, { sprechgruppen: [SUCHE] }),
      ]),
    });
    const [san, suche] = bloeckeVon(q);
    expect(kurz(san).zeilen).toEqual(['a ab-1 leitet', 'b ab-2 teilnehmer']);
    expect(kurz(suche).zeilen).toEqual(['a ab-3 teilnehmer', 'b ab-4 teilnehmer']);
  });

  it('nennt in der Bemerkung die anderen Blöcke derselben Stelle', () => {
    const q = quellen({
      abschnitte: daten([abschnitt(1, { sprechgruppen: [FUEHRUNG, SAN] })]),
    });
    const [eins, zwei] = bloeckeVon(q);
    expect(eins.zeilen[0].auchIn).toEqual([2]);
    expect(zwei.zeilen[0].auchIn).toEqual([1]);
  });

  it('setzt „über ‹Abschnitt›“ nur, wenn die Einheit kein, der Abschnitt aber ein Telefon hat', () => {
    const q = quellen({
      abschnitte: daten([
        abschnitt(1, { kurzbezeichnung: 'EA 2', sprechgruppen: [SAN], verbindungen: [mobil(1)] }),
        abschnitt(2, { kurzbezeichnung: 'EA 3', sprechgruppen: [SAN] }),
      ]),
      einheiten: daten([
        einheit(5, { abschnitt_id: 1, sprechgruppen: [SAN] }),
        einheit(6, { abschnitt_id: 1, sprechgruppen: [SAN], verbindungen: [mobil(2)] }),
        einheit(7, { abschnitt_id: 2, sprechgruppen: [SAN] }),
      ]),
    });
    const zeilen = bloeckeVon(q)[0].zeilen;
    const ueber = Object.fromEntries(zeilen.map((z) => [z.stelle, z.ueber]));
    expect(ueber).toMatchObject({ 'eh-5': 'EA 2', 'eh-6': null, 'eh-7': null });
  });

  it('stellt Stellen ohne Sprechgruppe in den letzten Block, mit Lücke „ohne Sprechgruppe“', () => {
    const q = quellen({
      fuehrungsstelle: fs({ rufname: 'Florian 11-1' }),
      abschnitte: daten([abschnitt(1, { kurzbezeichnung: 'EA 3', name: 'Logistik' })]),
      einheiten: daten([einheit(5, { abschnitt_id: 1, funkrufname: 'Rotkreuz 1/30-1' })]),
    });
    const bloecke = bloeckeVon(q);
    expect(bloecke).toHaveLength(1);
    expect(bloecke[0]).toMatchObject({ key: 'ohne', nummer: null, sprechgruppe: null });
    expect(kurz(bloecke[0]).zeilen).toEqual(['a fs -', 'b ab-1 -', 'c eh-5 -']);
    expect(bloecke[0].zeilen.map((z) => z.luecken.ohneSprechgruppe)).toEqual([false, true, true]);
  });

  it('zeigt jede Lücke einer Stelle nur an ihrem ersten Vorkommen', () => {
    const q = quellen({
      abschnitte: daten([abschnitt(1, { sprechgruppen: [FUEHRUNG, SAN] })]),
      einheiten: daten([einheit(5, { abschnitt_id: 1, sprechgruppen: [FUEHRUNG, SAN] })]),
    });
    const [eins, zwei] = bloeckeVon(q);
    const eh = (b: FunkplanBlock) => b.zeilen.find((z) => z.stelle === 'eh-5')!.luecken;
    expect(eh(eins)).toMatchObject({ ohneFunkrufname: true, ohneTelefon: true });
    expect(eh(zwei)).toMatchObject({ ohneFunkrufname: false, ohneTelefon: false });
  });

  it('zeigt „ohne Sprechgruppe“ auch, wenn eine gelöste, noch gehaltene Zeile weiter oben steht', () => {
    const vorher = quellen({
      sprechgruppen: daten([SAN]),
      abschnitte: daten([abschnitt(1, { sprechgruppen: [SAN] })]),
      einheiten: daten([einheit(5, { abschnitt_id: 1, sprechgruppen: [SAN] })]),
    });
    const gehalten = baueSprechgruppenplan(vorher, 7, {
      stellen: daten([]),
      skizze: { zustand: 'daten', daten: LEER_SKIZZE },
    });
    const nachher = quellen({
      sprechgruppen: daten([SAN]),
      abschnitte: daten([abschnitt(1, { sprechgruppen: [SAN] })]),
      einheiten: daten([einheit(5, { abschnitt_id: 1 })]),
    });
    const bloecke = baueFunkplanTabelle(nachher, 7, gehalten).bloecke;
    expect(bloecke.map((b) => b.key)).toEqual(['sg-2', 'ohne']);
    expect(bloecke[0].zeilen.map((z) => z.stelle)).toContain('eh-5');
    const imOhne = bloecke[1].zeilen.find((z) => z.stelle === 'eh-5')!;
    expect(imOhne.luecken.ohneSprechgruppe).toBe(true);
  });

  it('nennt die übergeordnete Stelle, wenn keine gemeinsame Sprechgruppe besteht', () => {
    const q = quellen({
      abschnitte: daten([abschnitt(1, { name: 'Sanitätsdienst', sprechgruppen: [SAN] })]),
      einheiten: daten([einheit(5, { abschnitt_id: 1, sprechgruppen: [SUCHE] })]),
    });
    const suche = bloeckeVon(q).find((b) => b.key === 'sg-3')!;
    expect(suche.zeilen[0].luecken.keineGemeinsameMit).toBe('Sanitätsdienst');
  });

  it('führt eine einsatzlokale Sprechgruppe ohne Träger als leeren Block mit Lücke', () => {
    const lokal = sg(9, 'DMO', 'DMO 9', true);
    const bloecke = bloeckeVon(quellen({ sprechgruppen: daten([lokal]) }));
    expect(bloecke).toHaveLength(1);
    expect(bloecke[0]).toMatchObject({ key: 'sg-9', ohneZuordnung: true, zeilen: [] });
  });

  it('nimmt externe Stellen mit „geplant“ auf, nie in den Block ohne Sprechgruppe', () => {
    const q = quellen({
      abschnitte: daten([abschnitt(1, { sprechgruppen: [FUEHRUNG] })]),
      stellen: daten([
        stelle(4, 'leitstelle', { bezeichnung: 'ILS', kanaele: [[FUEHRUNG, 'geplant']] }),
        stelle(5, 'behoerde', { bezeichnung: 'Ordnungsamt' }),
      ]) as Quelle<never>,
    });
    const bloecke = bloeckeVon(q);
    expect(bloecke).toHaveLength(1);
    expect(bloecke[0].zeilen.map((z) => [z.stelle, z.name, z.geplant])).toEqual([
      ['ab-1', 'Abschnitt 1', false],
      ['ks-4', 'ILS', true],
    ]);
  });

  it('kennt ohne Einheiten die Teilnehmer nicht vollständig', () => {
    const q = quellen({
      abschnitte: daten([abschnitt(1, { sprechgruppen: [SAN] })]),
      einheiten: { zustand: 'gesperrt', daten: [] },
    });
    expect(bloeckeVon(q)[0].teilnehmer).toMatchObject({ art: 'unvollstaendig' });
  });
});

describe('funkplanTabelleSicht (Plankopf)', () => {
  const q = quellen({
    abschnitte: daten([
      abschnitt(1, { sprechgruppen: [SAN] }),
      abschnitt(2, { sprechgruppen: [FUEHRUNG] }),
    ]),
    einheiten: daten([
      einheit(5, { abschnitt_id: 1, funkrufname: 'Musterstadt 64-1', sprechgruppen: [SAN] }),
      einheit(6, { abschnitt_id: 1, sprechgruppen: [SAN], verbindungen: [mobil(1)] }),
    ]),
  });
  const tabelle = baueFunkplanTabelle(q, 7);

  it('lässt ohne Ausschnitt und Schalter die Tabelle unverändert', () => {
    expect(funkplanTabelleSicht(tabelle, null, false)).toBe(tabelle);
  });

  it('zeigt im Ausschnitt nur dessen Stellen und Sprechgruppen, Nummern bleiben', () => {
    const sicht = funkplanTabelleSicht(
      tabelle,
      { elemente: new Set(['ab-1', 'eh-5', 'eh-6']), sprechgruppen: new Set([SAN.id]) },
      false,
    );
    expect(sicht.bloecke.map(kurz)).toEqual([
      { nummer: 2, zeilen: ['a ab-1 leitet', 'b eh-5 teilnehmer', 'c eh-6 teilnehmer'] },
    ]);
  });

  it('„Nur Lücken“ behält Zeilen mit Lücke und Blöcke mit Lücke am Kanal', () => {
    const sicht = funkplanTabelleSicht(tabelle, null, true);
    // EA 2 allein auf FUEHRUNG: Lücke „nur ein Teilnehmer“ am Block, die Zeile selbst ohne Lücke.
    // eh-6 ohne Funkrufname, eh-5 ohne Telefon.
    expect(sicht.bloecke.map(kurz)).toEqual([
      { nummer: 1, zeilen: [] },
      { nummer: 2, zeilen: ['b eh-5 teilnehmer', 'c eh-6 teilnehmer'] },
    ]);
  });
});
