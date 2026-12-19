import { describe, expect, it } from 'vitest';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import type { Einheit, EinheitPerioden, Einsatzperiode, PersonPerioden } from '../../api/types';
import {
  ablesestellen,
  bildeVerlauf,
  einheitenAn,
  staerkeAn,
  verlaufFenster,
} from '../../kraefte/verlauf/verlaufKern';
import { renderMitProviders } from '../../test/utils';
import { KURZBERICHT, STANDARDUMFANG } from './auswahl';
import Bloecke, { bildStuecke, ZEILEN_JE_BILD } from './Bloecke';
import { daten, periode, rohBericht } from './testdaten';
import { NICHT_GENUTZT, verdichteEinsatzbericht, type Abschnitt } from './verdichtung';

/**
 * Block Kräfteverlauf (LLH-2546, Entwurf
 * `docs/superpowers/specs/2026-12-19-w115aoeg-kraefteverlauf-einsatzbericht-design.md`).
 *
 * Testdaten (`rohBericht`): laufender Einsatz, Stand 02:00 UTC. Person 11 00:30–01:30, Person 12
 * ab 01:00 offen, Einheit 1 (Zug 1) ab 00:35 offen. Die Nacht der Sommerzeit: 00:30 UTC ist 01:30
 * MEZ, 01:00 UTC schon 03:00 MESZ.
 */

const konv: AnzeigeKonventionen = { zeitzone: 'Europe/Berlin' };

function abschnitte(roh = rohBericht()): Abschnitt[] {
  const b = verdichteEinsatzbericht(roh, konv, ['kraefteverlauf']);
  const block = b.bloecke.find((x) => x.schluessel === 'kraefteverlauf');
  if (!block) throw new Error('Block fehlt');
  return block.abschnitte;
}

function abschnitt(titel: string, roh = rohBericht()): Abschnitt {
  const a = abschnitte(roh).find((x) => x.titel === titel);
  if (!a) throw new Error(`Abschnitt ${titel} fehlt`);
  return a;
}

function tabelle(a: Abschnitt) {
  const t = a.inhalt.find((i) => i.art === 'tabelle');
  if (!t || t.art !== 'tabelle') throw new Error(`keine Tabelle in ${a.titel}`);
  return t;
}

function wert(a: Abschnitt, etikett: string): string | undefined {
  for (const i of a.inhalt)
    if (i.art === 'zeilen') return i.zeilen.find((z) => z.etikett === etikett)?.wert;
  return undefined;
}

const vermerke = (a: Abschnitt) => a.inhalt.flatMap((i) => (i.art === 'vermerk' ? [i.text] : []));

function eingetroffen(beginn: string, eintreffen: string, ende: string | null): Einsatzperiode {
  return { ...periode(beginn, ende), eintreffen_at: eintreffen };
}

describe('Block Kräfteverlauf – Platz', () => {
  it('steht im Standardumfang direkt nach „Kräfte“, nicht im Kurzbericht', () => {
    expect(STANDARDUMFANG.indexOf('kraefteverlauf')).toBe(STANDARDUMFANG.indexOf('kraefte') + 1);
    expect(KURZBERICHT).not.toContain('kraefteverlauf');
  });

  it('gliedert sich in Stärke über die Zeit, Stärke je Stunde, Kommen und Gehen', () => {
    expect(abschnitte().map((a) => a.titel)).toEqual([
      'Stärke über die Zeit',
      'Stärke je Stunde',
      'Kommen und Gehen der Einheiten',
    ]);
  });
});

describe('Block Kräfteverlauf – Zahlen', () => {
  it('Überblick: Zeitraum bis Stand, Höchststand mit Zeit, Einheiten insgesamt', () => {
    const a = abschnitt('Stärke über die Zeit');
    expect(wert(a, 'Zeitraum')).toBe('290130mrz26 bis 290400mrz26 (Stand)');
    expect(wert(a, 'Höchststand')).toBe('2 um 290300mrz26');
    expect(wert(a, 'Einheiten')).toBe('1');
    const bild = a.inhalt.find((i) => i.art === 'kraefteverlauf');
    expect(bild).toMatchObject({ vorlaeufig: true, ohneStaerke: null });
  });

  it('Stärke je Stunde: Beginn, jede volle Stunde, Ende', () => {
    expect(tabelle(abschnitt('Stärke je Stunde'))).toEqual({
      art: 'tabelle',
      kopf: ['Zeit', 'Stärke', 'vor Ort', 'alarmiert', 'Einheiten'],
      zeilen: [
        ['290130mrz26', '1', '0', '1', '0'],
        ['290300mrz26', '2', '0', '2', '1'],
        ['290400mrz26', '1', '0', '1', '1'],
      ],
    });
  });

  it('stimmt mit der Darstellung „Verlauf“ überein: derselbe Kern, dieselben Stellen', () => {
    const roh = rohBericht({
      einheitenPerioden: daten([
        {
          einheit_id: 1,
          perioden: [eingetroffen('2026-03-29T00:35:00', '2026-03-29T00:50:00', null)],
        },
        { einheit_id: 2, perioden: [periode('2026-03-29T00:40:00', '2026-03-29T01:40:00')] },
      ] as EinheitPerioden[]),
      personalPerioden: daten([
        {
          personal_id: 11,
          perioden: [eingetroffen('2026-03-29T00:30:00', '2026-03-29T00:45:00', null)],
        },
        { personal_id: 12, perioden: [periode('2026-03-29T00:40:00', '2026-03-29T01:40:00')] },
        { personal_id: 13, perioden: [periode('2026-03-29T01:10:00', null)] },
      ] as PersonPerioden[]),
    });
    // Wie `Kraefteverlauf.tsx` rechnet: dieselben Listen, Ende am Stand.
    const q = roh.quellen;
    if (
      q.einheiten.zustand !== 'daten' ||
      q.einheitenPerioden.zustand !== 'daten' ||
      q.personalPerioden.zustand !== 'daten'
    )
      throw new Error('Testdaten');
    const verlauf = bildeVerlauf({
      einheiten: q.einheiten.daten,
      einheitenPerioden: q.einheitenPerioden.daten,
      personen: q.personalPerioden.daten,
    });
    const fenster = verlaufFenster(verlauf.beginn, Date.parse(roh.geladenAt))!;
    const erwartet = ablesestellen(fenster, konv).map((t) => {
      const s = staerkeAn(verlauf.stufen!, t);
      return [s.imEinsatz, s.vorOrt, s.imEinsatz - s.vorOrt, einheitenAn(verlauf.zeilen, t)].map(
        String,
      );
    });
    expect(tabelle(abschnitt('Stärke je Stunde', roh)).zeilen.map((z) => z.slice(1))).toEqual(
      erwartet,
    );
    // Und an einer Stelle nachgezählt: um 01:30 UTC (03:30 MESZ) sind 11, 12 und 13 im Einsatz,
    // 11 vor Ort.
    expect(staerkeAn(verlauf.stufen!, Date.parse('2026-03-29T01:30:00Z'))).toEqual({
      imEinsatz: 3,
      vorOrt: 1,
    });
  });

  it('Kommen und Gehen: älteste oben, Ereignis als Wort, Sprung und Stärke danach', () => {
    const roh = rohBericht({
      einheitenPerioden: daten([
        {
          einheit_id: 1,
          perioden: [eingetroffen('2026-03-29T00:30:00', '2026-03-29T00:50:00', null)],
        },
        {
          einheit_id: 2,
          perioden: [
            { ...periode('2026-03-29T01:00:00', '2026-03-29T01:30:00'), ende_art: 'abloesung' },
          ],
        },
      ] as EinheitPerioden[]),
    });
    expect(tabelle(abschnitt('Kommen und Gehen der Einheiten', roh))).toEqual({
      art: 'tabelle',
      kopf: ['Zeit', 'Einheit', 'Ereignis', 'Personen', 'Stärke danach'],
      zeilen: [
        ['290130mrz26', 'Zug 1', 'Alarmierung', '+1', '1'],
        ['290150mrz26', 'Zug 1', 'Eintreffen', '±0', '1'],
        ['290300mrz26', 'Gruppe 1', 'Alarmierung', '+1', '2'],
        ['290330mrz26', 'Gruppe 1', 'Ablösung', '−1', '1'],
      ],
    });
  });

  it('nennt aufgelöste Einheiten mit Namen und „(aufgelöst)“', () => {
    const roh = rohBericht({
      einheitenAufgeloest: daten([
        { id: 9, name: 'Trupp Nord', aufgeloest_at: '2026-03-29T01:20:00' },
      ] as Einheit[]),
      einheitenPerioden: daten([
        { einheit_id: 9, perioden: [periode('2026-03-29T00:40:00', '2026-03-29T01:20:00')] },
      ] as EinheitPerioden[]),
    });
    expect(
      tabelle(abschnitt('Kommen und Gehen der Einheiten', roh)).zeilen.map((z) => z[1]),
    ).toEqual(['Trupp Nord (aufgelöst)', 'Trupp Nord (aufgelöst)']);
  });

  it('abgeschlossener Einsatz: endet am Abschluss, ohne „(Stand)“', () => {
    const roh = rohBericht();
    if (roh.quellen.einsatz.zustand !== 'daten') throw new Error('Testdaten');
    roh.quellen.einsatz = daten({
      ...roh.quellen.einsatz.daten,
      status: 'abgeschlossen',
      abgeschlossen_at: '2026-03-29T01:45:00',
    });
    const a = abschnitt('Stärke über die Zeit', roh);
    expect(wert(a, 'Zeitraum')).toBe('290130mrz26 bis 290345mrz26');
    expect(tabelle(abschnitt('Stärke je Stunde', roh)).zeilen.map((z) => z[0])).toEqual([
      '290130mrz26',
      '290300mrz26',
      '290345mrz26',
    ]);
    expect(a.inhalt.find((i) => i.art === 'kraefteverlauf')).toMatchObject({ vorlaeufig: false });
  });
});

describe('Block Kräfteverlauf – Sonderfälle', () => {
  it('ohne jede Periode: „keine Zeitachse erfasst“, kein Bild', () => {
    const [a] = abschnitte(
      rohBericht({ einheitenPerioden: daten([]), personalPerioden: daten([]) }),
    );
    expect(vermerke(a)).toEqual(['keine Zeitachse erfasst']);
    expect(a.inhalt.some((i) => i.art === 'kraefteverlauf')).toBe(false);
  });

  it('Personal im Einsatz nicht genutzt: Bild ohne Stärke, Stundentabelle als Vermerk', () => {
    const roh = rohBericht({ personalPerioden: { zustand: 'nicht-genutzt' } });
    const a = abschnitt('Stärke über die Zeit', roh);
    expect(wert(a, 'Höchststand')).toBe(NICHT_GENUTZT);
    expect(a.inhalt.find((i) => i.art === 'kraefteverlauf')).toMatchObject({
      ohneStaerke: 'Personal in diesem Einsatz nicht genutzt',
    });
    expect(vermerke(abschnitt('Stärke je Stunde', roh))).toEqual([
      'Personal in diesem Einsatz nicht genutzt',
    ]);
    expect(
      tabelle(abschnitt('Kommen und Gehen der Einheiten', roh)).zeilen.map((z) => z.slice(3)),
    ).toEqual([['—', '—']]);
  });

  it('Einheiten im Einsatz nicht genutzt: nur der Vermerk', () => {
    const roh = rohBericht({
      einheiten: { zustand: 'nicht-genutzt' },
      einheitenAufgeloest: { zustand: 'nicht-genutzt' },
      einheitenPerioden: { zustand: 'nicht-genutzt' },
    });
    expect(abschnitte(roh)).toEqual([{ inhalt: [{ art: 'vermerk', text: NICHT_GENUTZT }] }]);
  });
});

describe('Block Kräfteverlauf – Bild auf Papier', () => {
  it('teilt die Einheitenzeilen in Stücke zu 20', () => {
    expect(ZEILEN_JE_BILD).toBe(20);
    expect(bildStuecke(0)).toEqual([{ von: 0, bis: 0 }]);
    expect(bildStuecke(20)).toEqual([{ von: 0, bis: 20 }]);
    expect(bildStuecke(45)).toEqual([
      { von: 0, bis: 20 },
      { von: 20, bis: 40 },
      { von: 40, bis: 45 },
    ]);
  });

  it('zeichnet bei 45 Einheiten drei Bilder, nur das erste mit der Stärke, eine Legende', () => {
    const einheiten = Array.from({ length: 45 }, (_, i) => ({
      id: 100 + i,
      name: `Einheit ${String(i + 1).padStart(2, '0')}`,
    })) as Einheit[];
    const roh = rohBericht({
      einheiten: daten(einheiten),
      einheitenPerioden: daten(
        einheiten.map((e, i) => ({
          einheit_id: e.id,
          perioden: [periode(`2026-03-29T00:${String(30 + (i % 25)).padStart(2, '0')}:00`, null)],
        })) as EinheitPerioden[],
      ),
    });
    const bericht = verdichteEinsatzbericht(roh, konv, ['kraefteverlauf']);
    renderMitProviders(<Bloecke bericht={bericht} />);
    const bilder = [
      ...document.querySelectorAll('[data-lfh="bericht-kraefteverlauf-bild"][role="img"]'),
    ];
    expect(bilder).toHaveLength(3);
    expect(
      bilder.map((b) => b.querySelectorAll('[data-lfh="kraefteverlauf-zeile"]').length),
    ).toEqual([20, 20, 5]);
    expect(bilder.map((b) => !!b.querySelector('[data-lfh="kraefteverlauf-staerke"]'))).toEqual([
      true,
      false,
      false,
    ]);
    expect(bilder[1].getAttribute('aria-label')).toBe('Kräfteverlauf, Einheiten 21 bis 40 von 45');
    expect(document.querySelectorAll('[data-lfh="kraefteverlauf-legende"]')).toHaveLength(1);
  });
});
