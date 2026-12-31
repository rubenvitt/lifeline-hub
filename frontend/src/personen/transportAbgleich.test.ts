import { describe, expect, it } from 'vitest';
import type { TransportEingabe, TransportErwartetEingabe } from '../api/einsatzPerson';
import {
  aufFrischenStand,
  strittigeAngaben,
  strittigText,
  transportErwartet,
} from './transportAbgleich';

const leer: TransportErwartetEingabe = {
  prioritaet: null,
  art: null,
  fachrichtung: null,
  pzc_indikation: null,
  pzc_liste: null,
  pzc_dringlichkeit: null,
  pzc_dringlichkeit_aus_sk: false,
  zielklinik: null,
};
const stand = (s: Partial<TransportErwartetEingabe>): TransportErwartetEingabe => ({
  ...leer,
  ...s,
});

describe('transportErwartet (LLH-2744)', () => {
  it('liest den Cache, Liste nur mit Indikation, Marke nur mit Dringlichkeit', () => {
    expect(
      transportErwartet({
        transport_prioritaet: 'sofort',
        transport_pzc_liste: 'ost-1.1',
        transport_pzc_dringlichkeit_aus_sk: true,
        transport_zielklinik: '  Nord ',
      }),
    ).toEqual(stand({ prioritaet: 'sofort', zielklinik: 'Nord' }));
  });
});

describe('strittigeAngaben', () => {
  const erwartet = stand({ prioritaet: 'dringlich' });

  it('streitet nicht um Unberührtes und nicht um denselben Wert', () => {
    const eingabe: TransportEingabe = { prioritaet: 'sofort', art: null, fachrichtung: null };
    // Die Anmeldung hat die Zielklinik eingetragen: die Akte hat sie nicht angefasst.
    expect(
      strittigeAngaben(eingabe, erwartet, stand({ prioritaet: 'dringlich', zielklinik: 'Nord' })),
    ).toEqual([]);
    expect(strittigeAngaben(eingabe, erwartet, stand({ prioritaet: 'sofort' }))).toEqual([]);
  });

  it('nennt die Angabe, die zwei verschieden geändert haben, mit ihrem neuen Wert', () => {
    const eingabe: TransportEingabe = {
      prioritaet: 'dringlich',
      art: null,
      fachrichtung: null,
      zielklinik: 'Süd',
    };
    const strittig = strittigeAngaben(
      eingabe,
      erwartet,
      stand({ prioritaet: 'dringlich', zielklinik: 'Nord' }),
    );
    expect(strittig).toEqual([{ etikett: 'Zielklinik', anzeige: 'Nord' }]);
    expect(strittigText(strittig)).toBe('Zielklinik Nord');
    expect(
      strittigText(
        strittigeAngaben(
          { ...eingabe, zielklinik: null, prioritaet: 'sofort', art: 'mit_notarzt' },
          stand({ prioritaet: 'dringlich', zielklinik: 'Nord' }),
          stand({ prioritaet: 'normal', art: 'sitzend', zielklinik: 'Süd' }),
        ),
      ),
    ).toBe('Priorität normal · Art sitzend · Zielklinik Süd');
  });
});

describe('aufFrischenStand', () => {
  it('behält die eigene Änderung, nimmt Unberührtes frisch und den frischen Stand als erwartet', () => {
    const erwartet = stand({
      prioritaet: 'dringlich',
      pzc_indikation: '332',
      pzc_liste: 'ost-1.1',
      pzc_dringlichkeit: 1,
      pzc_dringlichkeit_aus_sk: true,
    });
    const eingabe: TransportEingabe = {
      prioritaet: 'sofort',
      art: null,
      fachrichtung: null,
      pzc_indikation: '332',
      pzc_liste: 'ost-1.1',
      pzc_dringlichkeit: 1,
      pzc_dringlichkeit_aus_sk: true,
      client_id: 'c-1',
      bestaetigt_personal_id: 7,
    };
    const frisch = stand({ prioritaet: 'normal', zielklinik: 'Nord', art: 'liegend' });
    expect(aufFrischenStand(eingabe, erwartet, frisch)).toEqual({
      prioritaet: 'sofort',
      art: 'liegend',
      fachrichtung: null,
      zielklinik: 'Nord',
      client_id: 'c-1',
      bestaetigt_personal_id: 7,
      erwartet: frisch,
    });
  });
});
