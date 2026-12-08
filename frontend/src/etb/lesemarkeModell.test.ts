import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EtbEintragAnzeige, EtbLesemarke } from '../api/types';
import { istUngelesen, lesemarkeImFenster, lesemarkeLinie, lesemarkeText } from './lesemarkeModell';

const BERLIN = { zeitzone: 'Europe/Berlin' };

function marke(over: Partial<EtbLesemarke>): EtbLesemarke {
  return { neue_anzahl: 0, hoechste_lfd_nr: 20, ...over };
}

describe('lesemarkeText', () => {
  afterEach(() => vi.useRealTimers());

  it('schweigt, wenn nichts Fremdes über der Marke liegt', () => {
    expect(
      lesemarkeText(marke({ gesichtet_at: '2026-09-22 11:04:00', gesichtet_lfd_nr: 20 }), BERLIN),
    ).toBeNull();
  });

  it('schweigt bei leerem Tagebuch — es gäbe nichts zu markieren', () => {
    expect(lesemarkeText({ neue_anzahl: 3 }, BERLIN)).toBeNull();
  });

  it('nennt Anzahl und Uhrzeit der letzten Sichtung in der Anzeigezone', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-22T12:00:00Z'));
    // 11:04 UTC ist 13:04 in Berlin (Sommerzeit) — derselbe Tag.
    expect(
      lesemarkeText(
        marke({ neue_anzahl: 14, gesichtet_at: '2026-09-22 11:04:00', gesichtet_lfd_nr: 6 }),
        BERLIN,
      ),
    ).toBe('14 neue Einträge seit der letzten Sichtung um 1304');
  });

  it('nennt den Tag, wenn die Sichtung nicht von heute ist', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-22T12:00:00Z'));
    expect(
      lesemarkeText(
        marke({ neue_anzahl: 1, gesichtet_at: '2026-09-21 20:30:00', gesichtet_lfd_nr: 6 }),
        BERLIN,
      ),
    ).toBe('1 neuer Eintrag seit der letzten Sichtung 212230');
  });

  it('behauptet ohne Marke keine Sichtung, die es nie gab', () => {
    expect(lesemarkeText(marke({ neue_anzahl: 412 }), BERLIN)).toBe(
      '412 noch nicht gesichtete Einträge',
    );
    expect(lesemarkeText(marke({ neue_anzahl: 1 }), BERLIN)).toBe(
      '1 noch nicht gesichteter Eintrag',
    );
  });
});

describe('lesemarkeLinie und lesemarkeImFenster (LLH-1149)', () => {
  afterEach(() => vi.useRealTimers());

  it('nennt Uhrzeit taktisch und Anzahl', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-22T12:00:00Z'));
    expect(
      lesemarkeLinie(
        marke({ neue_anzahl: 14, gesichtet_at: '2026-09-22 11:04:00', gesichtet_lfd_nr: 6 }),
        BERLIN,
      ),
    ).toBe('Neu seit 1304 · 14 Einträge');
    expect(
      lesemarkeLinie(
        marke({ neue_anzahl: 1, gesichtet_at: '2026-09-21 20:30:00', gesichtet_lfd_nr: 6 }),
        BERLIN,
      ),
    ).toBe('Neu seit 212230 · 1 Eintrag');
  });

  it('hat ohne Marke keinen Ort', () => {
    expect(lesemarkeLinie(marke({ neue_anzahl: 3 }), BERLIN)).toBeNull();
  });

  it('steht nur ohne Filter, mit geladener Marke und Neuerem dahinter in der Achse', () => {
    const m = marke({ neue_anzahl: 2, gesichtet_lfd_nr: 5 });
    expect(lesemarkeImFenster(m, [4, 5, 6, 7], false)).toBe(true);
    expect(lesemarkeImFenster(m, [4, 5, 6, 7], true)).toBe(false);
    expect(lesemarkeImFenster(m, [6, 7], false)).toBe(false);
    expect(lesemarkeImFenster(m, [4, 5], false)).toBe(false);
    expect(lesemarkeImFenster(marke({ neue_anzahl: 0, gesichtet_lfd_nr: 5 }), [5, 6], false)).toBe(
      false,
    );
  });
});

describe('istUngelesen (LLH-2289, Marke „Neu“ in der Zeit-Ordnung)', () => {
  function eintrag(over: Partial<EtbEintragAnzeige>): EtbEintragAnzeige {
    return {
      id: 1,
      lfd_nr: 1,
      typ: 'meldung',
      inhalt: 'x',
      erfasser_id: 2,
      erfasser_name: 'Fremd',
      ereigniszeit: '2026-05-23 10:00:00',
      received_at: '2026-05-23 10:00:00',
      folgeauftraege: [],
      berichtigt_durch: [],
      einheiten: [],
      anhaenge: [],
      ...over,
    };
  }
  const m = marke({ neue_anzahl: 2, gesichtet_lfd_nr: 10 });
  const ich = { eigeneBenutzerId: 1, ohneSystem: false };

  it('trägt ein fremder Eintrag über der Marke', () => {
    expect(istUngelesen(eintrag({ lfd_nr: 11 }), m, ich)).toBe(true);
  });

  it('trägt der eigene Eintrag nicht: wer ihn schrieb, hat ihn gesehen', () => {
    expect(istUngelesen(eintrag({ lfd_nr: 11, erfasser_id: 1 }), m, ich)).toBe(false);
  });

  it('trägt der zuletzt gesichtete Eintrag nicht', () => {
    expect(istUngelesen(eintrag({ lfd_nr: 10 }), m, ich)).toBe(false);
  });

  it('trägt ohne gesetzte Marke keine Zeile', () => {
    expect(istUngelesen(eintrag({ lfd_nr: 11 }), undefined, ich)).toBe(false);
    expect(istUngelesen(eintrag({ lfd_nr: 11 }), marke({ neue_anzahl: 3 }), ich)).toBe(false);
  });

  it('trägt keine Zeile, solange die eigene Benutzer-ID fehlt (`/me` lädt, offline ohne Cache)', () => {
    // Sonst trüge jede eigene Zeile über der Marke kurz „Neu“, anders als die Server-Zählung.
    const ohneMich = { eigeneBenutzerId: undefined, ohneSystem: false };
    expect(istUngelesen(eintrag({ lfd_nr: 11, erfasser_id: 1 }), m, ohneMich)).toBe(false);
    expect(istUngelesen(eintrag({ lfd_nr: 11 }), m, { ...ohneMich, eigeneBenutzerId: null })).toBe(
      false,
    );
  });

  it('zählt Systemeinträge nur, wenn die Marke sie mitzählt', () => {
    const system = eintrag({ lfd_nr: 12, typ: 'system' });
    expect(istUngelesen(system, m, { eigeneBenutzerId: 1, ohneSystem: true })).toBe(false);
    expect(istUngelesen(system, m, { eigeneBenutzerId: 1, ohneSystem: false })).toBe(true);
  });
});
