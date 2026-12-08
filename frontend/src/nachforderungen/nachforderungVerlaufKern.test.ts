import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import type { Nachforderung } from '../api/types';
import {
  nachforderungVerlaufAussage,
  nachforderungZeile,
  verlaufNachforderungen,
} from './nachforderungVerlaufKern';

dayjs.extend(utc);
const ms = (s: string) => dayjs.utc(s).valueOf();

type Felder = Parameters<typeof nachforderungZeile>[0] & Pick<Nachforderung, 'id'>;
const nf = (over: Partial<Felder> = {}): Felder => ({
  id: 1,
  status: 'angefordert',
  angefordert_at: '2026-12-08 08:00:00',
  zugesagt_at: null,
  unterwegs_at: null,
  eingetroffen_at: null,
  abgelehnt_at: null,
  zurueckgezogen_at: null,
  ...over,
});

describe('nachforderungZeile (LLH-2360)', () => {
  it('eingetroffen: drei Phasen aus den Feldern, keine offen', () => {
    const z = nachforderungZeile(
      nf({
        status: 'eingetroffen',
        zugesagt_at: '2026-12-08 08:15:00',
        unterwegs_at: '2026-12-08 08:25:00',
        eingetroffen_at: '2026-12-08 09:10:00',
      }),
    );
    expect(z.beginn).toBe(ms('2026-12-08 08:00:00'));
    expect(z.phasen).toEqual([
      { von: ms('2026-12-08 08:00:00'), bis: ms('2026-12-08 08:15:00'), ton: 'zusage' },
      { von: ms('2026-12-08 08:15:00'), bis: ms('2026-12-08 08:25:00'), ton: 'abmarsch' },
      { von: ms('2026-12-08 08:25:00'), bis: ms('2026-12-08 09:10:00'), ton: 'unterwegs' },
    ]);
    expect(z.abbruch).toBeNull();
  });

  it('angefordert: „bis Zusage“ offen; zugesagt: „bis Abmarsch“ offen', () => {
    expect(nachforderungZeile(nf()).phasen).toEqual([
      { von: ms('2026-12-08 08:00:00'), bis: null, ton: 'zusage' },
    ]);
    const zugesagt = nachforderungZeile(
      nf({ status: 'zugesagt', zugesagt_at: '2026-12-08 08:15:00' }),
    ).phasen;
    expect(zugesagt[zugesagt.length - 1]).toEqual({
      von: ms('2026-12-08 08:15:00'),
      bis: null,
      ton: 'abmarsch',
    });
  });

  it('zurückgenommenes „Eingetroffen“ (LLH-1539): Server leert den Stempel, „unterwegs“ ist offen', () => {
    const z = nachforderungZeile(
      nf({
        status: 'unterwegs',
        zugesagt_at: '2026-12-08 08:15:00',
        unterwegs_at: '2026-12-08 08:25:00',
        eingetroffen_at: null,
      }),
    );
    expect(z.phasen[z.phasen.length - 1]).toEqual({
      von: ms('2026-12-08 08:25:00'),
      bis: null,
      ton: 'unterwegs',
    });
  });

  it('ein Zeitstempel über dem Status gilt nicht', () => {
    const z = nachforderungZeile(
      nf({
        status: 'zugesagt',
        zugesagt_at: '2026-12-08 08:15:00',
        eingetroffen_at: '2026-12-08 09:00:00',
      }),
    );
    expect(z.phasen.map((p) => [p.ton, p.bis])).toEqual([
      ['zusage', ms('2026-12-08 08:15:00')],
      ['abmarsch', null],
    ]);
  });

  it('erreicht ohne Zeitstempel (Altbestand): keine falsch offene Phase', () => {
    // Unterwegs ohne `unterwegs_at`: „bis Abmarsch“ geht in „unterwegs“ auf, das offen ist.
    const z = nachforderungZeile(nf({ status: 'unterwegs', zugesagt_at: '2026-12-08 08:15:00' }));
    expect(z.phasen.map((p) => [p.ton, p.bis])).toEqual([
      ['zusage', ms('2026-12-08 08:15:00')],
      ['unterwegs', null],
    ]);
    // Eingetroffen ohne `eingetroffen_at`: nichts ist offen.
    const fertig = nachforderungZeile(
      nf({ status: 'eingetroffen', zugesagt_at: '2026-12-08 08:15:00' }),
    );
    expect(fertig.phasen.every((p) => p.bis != null)).toBe(true);
  });

  it('abgelehnt und zurückgezogen enden mit dem Wort, keine Phase offen', () => {
    const ab = nachforderungZeile(nf({ status: 'abgelehnt', abgelehnt_at: '2026-12-08 09:30:00' }));
    expect(ab.phasen).toEqual([]);
    expect(ab.abbruch).toEqual({ zeit: ms('2026-12-08 09:30:00'), wort: 'abgelehnt' });
    const zu = nachforderungZeile(
      nf({
        status: 'zurueckgezogen',
        zugesagt_at: '2026-12-08 08:15:00',
        zurueckgezogen_at: '2026-12-08 08:40:00',
      }),
    );
    expect(zu.phasen).toEqual([
      { von: ms('2026-12-08 08:00:00'), bis: ms('2026-12-08 08:15:00'), ton: 'zusage' },
    ]);
    expect(zu.abbruch?.wort).toBe('zurückgezogen');
  });
});

describe('verlaufNachforderungen', () => {
  const JETZT = ms('2026-12-08 22:00:00');

  it('offene und die in den letzten 12 h abgeschlossenen, in der Folge der Anforderung', () => {
    const liste = [
      nf({ id: 5, angefordert_at: '2026-12-08 10:00:00' }),
      nf({
        id: 2,
        status: 'eingetroffen',
        angefordert_at: '2026-12-08 07:00:00',
        eingetroffen_at: '2026-12-08 09:00:00',
      }),
      nf({
        id: 3,
        status: 'eingetroffen',
        angefordert_at: '2026-12-08 08:00:00',
        eingetroffen_at: '2026-12-08 10:00:00',
      }),
      nf({ id: 4, status: 'abgelehnt', abgelehnt_at: '2026-12-08 12:00:00' }),
      nf({ id: 1, angefordert_at: '2026-12-08 10:00:00' }),
    ];
    expect(verlaufNachforderungen(liste, JETZT).map((n) => n.id)).toEqual([3, 4, 1, 5]);
  });

  it('ohne Abschlusszeit (Altbestand) bleibt eine eingetroffene sichtbar', () => {
    expect(
      verlaufNachforderungen([nf({ status: 'eingetroffen' })], JETZT).map((n) => n.id),
    ).toEqual([1]);
  });
});

describe('nachforderungVerlaufAussage', () => {
  it('zählt Nachforderungen und offene', () => {
    expect(
      nachforderungVerlaufAussage([
        nachforderungZeile(nf()),
        nachforderungZeile(nf({ status: 'abgelehnt' })),
      ]),
    ).toBe('Verlauf: 2 Nachforderungen, davon 1 offen');
  });
});
