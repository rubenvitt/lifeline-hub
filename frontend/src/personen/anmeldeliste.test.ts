import { describe, expect, it } from 'vitest';
import type { RettungsmittelStand } from '../api/types';
import {
  anmeldeFolge,
  anmeldeKlartext,
  anmeldeliste,
  hatTransportStand,
  rettungsmittelKurz,
  wartetAufAnmeldung,
  zielEingabe,
  type AnmeldePerson,
} from './anmeldeliste';
import type { PzcAnzeige } from './pzc';

function person(teil: Partial<AnmeldePerson> & { registrier_nr: number }): AnmeldePerson {
  return {
    status: 'betroffen',
    storniert_at: null,
    versorgung: null,
    aktuelle_verbleib_art: null,
    aktuelle_uhs_id: null,
    aktuelle_sichtung_at: null,
    transport_prioritaet: 'normal',
    transport_art: null,
    transport_fachrichtung: null,
    transport_pzc_indikation: null,
    transport_pzc_dringlichkeit: null,
    transport_zielklinik: null,
    ...teil,
  } as AnmeldePerson;
}

describe('hatTransportStand', () => {
  it('jedes Feld zählt, auch die Zielklinik allein', () => {
    const leer = person({ registrier_nr: 1, transport_prioritaet: null });
    expect(hatTransportStand(leer)).toBe(false);
    expect(hatTransportStand({ ...leer, transport_zielklinik: 'Klinikum Nord' })).toBe(true);
    expect(hatTransportStand({ ...leer, transport_pzc_dringlichkeit: 2 })).toBe(true);
    expect(hatTransportStand({ ...leer, transport_art: 'liegend' })).toBe(true);
  });
});

describe('wartetAufAnmeldung', () => {
  it('angetroffen, mit Transportstand, ohne Verbleib (offen oder UHS)', () => {
    expect(wartetAufAnmeldung(person({ registrier_nr: 1 }))).toBe(true);
    expect(wartetAufAnmeldung(person({ registrier_nr: 1, aktuelle_uhs_id: 3 }))).toBe(true);
  });

  it('nicht ohne Transportstand, mit Verbleib, unterwegs, storniert oder nicht angetroffen', () => {
    expect(wartetAufAnmeldung(person({ registrier_nr: 1, transport_prioritaet: null }))).toBe(
      false,
    );
    expect(
      wartetAufAnmeldung(person({ registrier_nr: 1, aktuelle_verbleib_art: 'transport' })),
    ).toBe(false);
    expect(wartetAufAnmeldung(person({ registrier_nr: 1, versorgung: 'unterwegs' }))).toBe(false);
    expect(
      wartetAufAnmeldung(person({ registrier_nr: 1, storniert_at: '2026-12-09 10:00:00' })),
    ).toBe(false);
    expect(wartetAufAnmeldung(person({ registrier_nr: 1, status: 'vermisst' }))).toBe(false);
  });
});

describe('anmeldeFolge', () => {
  it('Dringlichkeit, dann Priorität, dann älteste Sichtung, dann Registriernummer', () => {
    const p = [
      person({ registrier_nr: 1 }),
      person({ registrier_nr: 2, transport_pzc_dringlichkeit: 3 }),
      person({ registrier_nr: 3, transport_pzc_dringlichkeit: 1, transport_prioritaet: 'normal' }),
      person({ registrier_nr: 4, transport_pzc_dringlichkeit: 1, transport_prioritaet: 'sofort' }),
      person({ registrier_nr: 5, transport_prioritaet: 'dringlich' }),
      person({ registrier_nr: 6, aktuelle_sichtung_at: '2026-12-09 09:00:00' }),
      person({ registrier_nr: 7, aktuelle_sichtung_at: '2026-12-09 08:00:00' }),
      person({ registrier_nr: 8, transport_prioritaet: null, transport_zielklinik: 'X' }),
      person({ registrier_nr: 9, aktuelle_verbleib_art: 'entlassung' }),
    ];
    expect(anmeldeliste(p).map((x) => x.registrier_nr)).toEqual([4, 3, 2, 5, 7, 6, 1, 8]);
  });

  it('gleiche Schlüssel fallen auf die Registriernummer zurück', () => {
    expect(anmeldeFolge(person({ registrier_nr: 2 }), person({ registrier_nr: 1 }))).toBe(1);
  });
});

describe('anmeldeKlartext', () => {
  const anzeige = (teil: Partial<PzcAnzeige>): PzcAnzeige =>
    ({
      gruppen: ['332', '67', '1'],
      code: '332 67 1',
      indikationText: 'STEMI / OMI',
      alterJahre: 67,
      dringlichkeit: 1,
      fehlt: [],
      klartext: '',
      ...teil,
    }) as PzcAnzeige;

  it('ohne PZC', () => {
    expect(anmeldeKlartext(null)).toBe('PZC fehlt');
  });

  it('Wortlaut der Indikation und jede Lücke als Wort', () => {
    expect(anmeldeKlartext(anzeige({}))).toBe('STEMI / OMI');
    expect(anmeldeKlartext(anzeige({ fehlt: ['Dringlichkeit', 'Alter'] }))).toBe(
      'STEMI / OMI · Alter fehlt · Dringlichkeit fehlt',
    );
    expect(anmeldeKlartext(anzeige({ indikationText: null, fehlt: ['Indikation'] }))).toBe(
      'Indikation fehlt',
    );
  });
});

describe('rettungsmittelKurz', () => {
  const stand = (teil: Partial<RettungsmittelStand>) =>
    ({ art: 'RTW', rufnamen: [], leitstelle_einsatznummer: null, ...teil }) as RettungsmittelStand;

  it('ohne Anforderung null', () => {
    expect(rettungsmittelKurz({ rettungsmittel: null })).toBeNull();
  });

  it('erster Rufname, sonst Art, dazu die Einsatznummer', () => {
    expect(rettungsmittelKurz({ rettungsmittel: stand({}) })).toBe('RTW');
    expect(
      rettungsmittelKurz({
        rettungsmittel: stand({ rufnamen: ['RTW 1', 'B'], leitstelle_einsatznummer: '4711' }),
      }),
    ).toBe('RTW 1 · Einsatznr. 4711');
  });
});

describe('zielEingabe', () => {
  const basis = {
    transport_prioritaet: 'dringlich',
    transport_art: 'liegend',
    transport_fachrichtung: 'unfallchirurgie',
    transport_pzc_indikation: '332',
    transport_pzc_dringlichkeit: 1,
    transport_pzc_liste: 'PZC 2026',
    transport_pzc_dringlichkeit_aus_sk: true,
  } as unknown as Parameters<typeof zielEingabe>[0];

  it('trägt den ganzen Stand samt Marke „aus Sichtung“ fort, Zielklinik getrimmt', () => {
    expect(zielEingabe(basis, '  Klinikum Nord ')).toEqual({
      prioritaet: 'dringlich',
      art: 'liegend',
      fachrichtung: 'unfallchirurgie',
      pzc_indikation: '332',
      pzc_dringlichkeit: 1,
      pzc_liste: 'PZC 2026',
      pzc_dringlichkeit_aus_sk: true,
      zielklinik: 'Klinikum Nord',
      erwartet: {
        prioritaet: 'dringlich',
        art: 'liegend',
        fachrichtung: 'unfallchirurgie',
        pzc_indikation: '332',
        pzc_liste: 'PZC 2026',
        pzc_dringlichkeit: 1,
        pzc_dringlichkeit_aus_sk: true,
        zielklinik: null,
      },
    });
  });

  it('trägt den Stand beim Öffnen samt alter Zielklinik als `erwartet` (LLH-2744)', () => {
    expect(
      zielEingabe({ ...basis, transport_zielklinik: 'Klinikum Süd' }, 'Klinikum Nord').erwartet,
    ).toMatchObject({ prioritaet: 'dringlich', zielklinik: 'Klinikum Süd' });
  });

  it('leere Zielklinik hebt die Zuweisung auf', () => {
    expect(zielEingabe(basis, '   ')).not.toHaveProperty('zielklinik');
    expect(zielEingabe(basis, null)).not.toHaveProperty('zielklinik');
  });

  it('ohne PZC keine PZC-Felder; ohne Dringlichkeit keine Marke; ohne Indikation keine Liste', () => {
    const ohne = {
      ...basis,
      transport_pzc_indikation: null,
      transport_pzc_dringlichkeit: null,
    };
    expect(zielEingabe(ohne, 'K')).toEqual({
      prioritaet: 'dringlich',
      art: 'liegend',
      fachrichtung: 'unfallchirurgie',
      zielklinik: 'K',
      erwartet: expect.objectContaining({ pzc_indikation: null, pzc_dringlichkeit: null }),
    });
    expect(zielEingabe({ ...basis, transport_pzc_indikation: null }, 'K')).toMatchObject({
      pzc_indikation: null,
      pzc_dringlichkeit: 1,
      pzc_liste: null,
      pzc_dringlichkeit_aus_sk: true,
    });
    expect(zielEingabe({ ...basis, transport_pzc_dringlichkeit: null }, 'K')).toMatchObject({
      pzc_dringlichkeit: null,
      pzc_dringlichkeit_aus_sk: false,
    });
    expect(zielEingabe({ ...basis, transport_pzc_dringlichkeit_aus_sk: null }, 'K')).toMatchObject({
      pzc_dringlichkeit_aus_sk: false,
    });
  });
});
