import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import {
  auftragVerlaufAussage,
  auftragVerlaufHinweis,
  auftragZeile,
  verlaufAuftraege,
  type AuftragFelder,
} from './auftragVerlaufKern';

dayjs.extend(utc);
const ms = (s: string) => dayjs.utc(s).valueOf();

type Felder = AuftragFelder & { id: number };
const quittiert = (zeit: string | null) => ({
  quittiert_at: zeit,
  angenommen_at: null,
  erledigt_at: null,
  abgelehnt_at: null,
});
const auftrag = (over: Partial<Felder> = {}): Felder => ({
  id: 1,
  bearbeitungsstatus: 'offen',
  erteilt_at: '2026-12-08 08:00:00',
  in_arbeit_at: null,
  vollzogen_at: null,
  abgenommen_at: null,
  aufgehoben_at: null,
  empfaenger: [quittiert(null)],
  ...over,
});

describe('auftragZeile (LLH-2360)', () => {
  it('abgenommen: vier Phasen aus den Feldern, keine offen', () => {
    const z = auftragZeile(
      auftrag({
        bearbeitungsstatus: 'abgenommen',
        empfaenger: [quittiert('2026-12-08 08:05:00'), quittiert('2026-12-08 08:10:00')],
        in_arbeit_at: '2026-12-08 08:20:00',
        vollzogen_at: '2026-12-08 09:00:00',
        abgenommen_at: '2026-12-08 09:15:00',
      }),
    );
    expect(z.phasen).toEqual([
      { von: ms('2026-12-08 08:00:00'), bis: ms('2026-12-08 08:10:00'), ton: 'quittung' },
      { von: ms('2026-12-08 08:10:00'), bis: ms('2026-12-08 08:20:00'), ton: 'beginn' },
      { von: ms('2026-12-08 08:20:00'), bis: ms('2026-12-08 09:00:00'), ton: 'bearbeitung' },
      { von: ms('2026-12-08 09:00:00'), bis: ms('2026-12-08 09:15:00'), ton: 'abnahme' },
    ]);
    expect(z.abbruch).toBeNull();
  });

  it('offen: „bis Quittung“ offen, bis jeder Empfänger quittiert hat; dann „bis Beginn“', () => {
    const teil = auftragZeile(
      auftrag({ empfaenger: [quittiert('2026-12-08 08:05:00'), quittiert(null)] }),
    );
    expect(teil.phasen).toEqual([{ von: ms('2026-12-08 08:00:00'), bis: null, ton: 'quittung' }]);
    const alle = auftragZeile(
      auftrag({ empfaenger: [quittiert('2026-12-08 08:05:00'), quittiert('2026-12-08 08:07:00')] }),
    );
    expect(alle.phasen.map((p) => [p.ton, p.bis])).toEqual([
      ['quittung', ms('2026-12-08 08:07:00')],
      ['beginn', null],
    ]);
  });

  it('in Bearbeitung ohne alle Quittungen: „bis Quittung“ geht in „bis Beginn“ auf', () => {
    const z = auftragZeile(
      auftrag({
        bearbeitungsstatus: 'in_arbeit',
        empfaenger: [quittiert('2026-12-08 08:05:00'), quittiert(null)],
        in_arbeit_at: '2026-12-08 08:30:00',
      }),
    );
    expect(z.phasen).toEqual([
      { von: ms('2026-12-08 08:00:00'), bis: ms('2026-12-08 08:30:00'), ton: 'beginn' },
      { von: ms('2026-12-08 08:30:00'), bis: null, ton: 'bearbeitung' },
    ]);
  });

  it('vollzogen ohne Abnahme: „bis Abnahme“ ist offen', () => {
    const z = auftragZeile(
      auftrag({
        bearbeitungsstatus: 'vollzogen',
        empfaenger: [quittiert('2026-12-08 08:05:00')],
        in_arbeit_at: '2026-12-08 08:20:00',
        vollzogen_at: '2026-12-08 09:00:00',
      }),
    );
    expect(z.phasen[z.phasen.length - 1]).toEqual({
      von: ms('2026-12-08 09:00:00'),
      bis: null,
      ton: 'abnahme',
    });
  });

  it('vollzogen ohne Beginn: „bis Beginn“ geht in „in Bearbeitung“ auf', () => {
    const z = auftragZeile(
      auftrag({
        bearbeitungsstatus: 'vollzogen',
        empfaenger: [quittiert('2026-12-08 08:05:00')],
        vollzogen_at: '2026-12-08 09:00:00',
      }),
    );
    expect(z.phasen.map((p) => [p.ton, p.bis])).toEqual([
      ['quittung', ms('2026-12-08 08:05:00')],
      ['bearbeitung', ms('2026-12-08 09:00:00')],
      ['abnahme', null],
    ]);
  });

  it('aufgehoben endet mit dem Wort, keine Phase offen', () => {
    const z = auftragZeile(
      auftrag({
        bearbeitungsstatus: 'aufgehoben',
        empfaenger: [quittiert('2026-12-08 08:05:00')],
        aufgehoben_at: '2026-12-08 08:40:00',
      }),
    );
    expect(z.phasen).toEqual([
      { von: ms('2026-12-08 08:00:00'), bis: ms('2026-12-08 08:05:00'), ton: 'quittung' },
    ]);
    expect(z.abbruch).toEqual({ zeit: ms('2026-12-08 08:40:00'), wort: 'aufgehoben' });
  });
});

describe('auftragVerlaufHinweis', () => {
  it('nennt fehlende Quittungen und den Stand der Helfer-App', () => {
    expect(
      auftragVerlaufHinweis(
        auftrag({
          empfaenger: [
            { ...quittiert('2026-12-08 08:05:00'), angenommen_at: '2026-12-08 08:06:00' },
            quittiert(null),
            {
              ...quittiert('2026-12-08 08:05:00'),
              angenommen_at: '2026-12-08 08:06:00',
              erledigt_at: '2026-12-08 08:50:00',
            },
          ],
        }),
      ),
    ).toBe('Quittung 2 von 3 · Helfer-App: 1 angenommen, 1 erledigt');
  });

  it('ein einzelner Empfänger braucht keinen Zähler; ohne Helfer-App nichts', () => {
    expect(auftragVerlaufHinweis(auftrag())).toBeNull();
  });
});

describe('verlaufAuftraege', () => {
  const JETZT = ms('2026-12-08 22:00:00');

  it('offene und die in den letzten 12 h abgeschlossenen, je einmal, in der Folge der Erteilung', () => {
    const liste = [
      auftrag({ id: 5, erteilt_at: '2026-12-08 10:00:00' }),
      auftrag({
        id: 2,
        bearbeitungsstatus: 'abgenommen',
        erteilt_at: '2026-12-08 07:00:00',
        abgenommen_at: '2026-12-08 09:00:00',
      }),
      auftrag({
        id: 3,
        bearbeitungsstatus: 'vollzogen',
        erteilt_at: '2026-12-08 08:00:00',
        vollzogen_at: '2026-12-08 10:30:00',
      }),
      auftrag({
        id: 4,
        bearbeitungsstatus: 'aufgehoben',
        erteilt_at: '2026-12-08 09:00:00',
        aufgehoben_at: '2026-12-08 12:00:00',
      }),
      auftrag({ id: 1, bearbeitungsstatus: 'in_arbeit', erteilt_at: '2026-12-08 10:00:00' }),
      auftrag({ id: 5, erteilt_at: '2026-12-08 10:00:00' }),
    ];
    expect(verlaufAuftraege(liste, JETZT).map((a) => a.id)).toEqual([3, 4, 1, 5]);
  });
});

describe('auftragVerlaufAussage', () => {
  it('zählt Aufträge und offene', () => {
    expect(
      auftragVerlaufAussage([
        auftragZeile(auftrag()),
        auftragZeile(auftrag({ bearbeitungsstatus: 'aufgehoben' })),
      ]),
    ).toBe('Verlauf: 2 Aufträge, davon 1 offen');
  });
});
