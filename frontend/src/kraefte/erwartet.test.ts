import { describe, expect, it } from 'vitest';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import {
  erwarteteNachforderungen,
  erwarteteRufnamen,
  type ErwartetEinheit,
  type ErwartetQuelle,
} from './erwartet';

dayjs.extend(utc);

const JETZT = dayjs.utc('2026-06-12 14:00:00').valueOf();

function nf(teil: Partial<ErwartetQuelle> & { id: number }): ErwartetQuelle {
  return {
    art: 'RTW',
    anzahl: 2,
    status: 'zugesagt',
    eintreffen_erwartet_at: null,
    einheit_ids: [],
    material_ids: [],
    zusage_rufnamen: [],
    ziel_br_id: null,
    ziel_abschnitt_id: null,
    ziel_text: null,
    ...teil,
  };
}

function einheit(teil: Partial<ErwartetEinheit> & { id: number; name: string }): ErwartetEinheit {
  return { funkrufname: null, nachforderung_id: null, aufgeloest_at: null, ...teil };
}

describe('erwarteteNachforderungen (LLH-2295 D2/D3, Kräfteübersicht)', () => {
  it('zugesagt und unterwegs mit Restmenge sind erwartet, alles andere nicht', () => {
    const zeilen = erwarteteNachforderungen(
      [
        nf({ id: 1, status: 'angefordert' }),
        nf({ id: 2, status: 'zugesagt' }),
        nf({ id: 3, status: 'unterwegs' }),
        nf({ id: 4, status: 'eingetroffen' }),
        nf({ id: 5, status: 'abgelehnt' }),
        nf({ id: 6, status: 'zurueckgezogen' }),
        // Alles schon als Einheit übernommen: nichts mehr erwartet.
        nf({ id: 7, status: 'unterwegs', anzahl: 1, einheit_ids: [40] }),
      ],
      null,
      JETZT,
    );
    expect(zeilen.map((z) => z.nachforderung.id).sort()).toEqual([2, 3]);
  });

  it('eine Zeile je Nachforderung mit Restmenge im Titel, offene Rufnamen unter „Wer“', () => {
    const [z] = erwarteteNachforderungen(
      [
        nf({
          id: 2,
          anzahl: 3,
          einheit_ids: [40],
          zusage_rufnamen: ['83-1', '83-2', '83-3'],
          status: 'unterwegs',
          eintreffen_erwartet_at: '2026-06-12 15:30:00',
        }),
      ],
      [einheit({ id: 40, name: '83-1', nachforderung_id: 2 })],
      JETZT,
    );
    expect(z.titel).toBe('2× RTW');
    expect(z.wer).toEqual(['83-2', '83-3']);
    expect(z.stufe).toBe('unterwegs');
    expect(z.eintreffen).toBe('2026-06-12 15:30:00');
    expect(z.ueberfaellig).toBe(false);
  });

  it('ohne Anzahl gilt 1; ein verstrichenes Eintreffen ist überfällig', () => {
    const [z] = erwarteteNachforderungen(
      [nf({ id: 2, anzahl: null, eintreffen_erwartet_at: '2026-06-12 13:00:00' })],
      null,
      JETZT,
    );
    expect(z.titel).toBe('1× RTW');
    expect(z.ueberfaellig).toBe(true);
  });

  it('Folge: nach Eintreffen, ohne Zeit danach, bei gleicher Zeit unterwegs vor zugesagt', () => {
    const zeilen = erwarteteNachforderungen(
      [
        nf({ id: 1, art: 'KTW' }),
        nf({ id: 2, art: 'NEF', eintreffen_erwartet_at: '2026-06-12 16:00:00' }),
        nf({
          id: 3,
          art: 'GW-San',
          status: 'unterwegs',
          eintreffen_erwartet_at: '2026-06-12 16:00:00',
        }),
        nf({ id: 4, art: 'ELW 1', eintreffen_erwartet_at: '2026-06-12 15:00:00' }),
      ],
      null,
      JETZT,
    );
    expect(zeilen.map((z) => z.nachforderung.id)).toEqual([4, 3, 2, 1]);
  });
});

describe('erwarteteRufnamen (LLH-2295 D3, Fahrzeuge und Einheiten)', () => {
  it('nur Zusagen mit Rufnamen; je offenem Rufnamen eine Zeile mit der Art', () => {
    const zeilen = erwarteteRufnamen(
      [
        nf({ id: 1, art: 'Sandsäcke', anzahl: 2000 }),
        nf({
          id: 2,
          zusage_rufnamen: ['Rotkreuz Musterstadt 83-1', 'Rotkreuz Musterstadt 83-2'],
          status: 'unterwegs',
        }),
      ],
      [],
      JETZT,
    );
    expect(zeilen.map((z) => [z.titel, z.art])).toEqual([
      ['Rotkreuz Musterstadt 83-1', 'RTW'],
      ['Rotkreuz Musterstadt 83-2', 'RTW'],
    ]);
    expect(new Set(zeilen.map((z) => z.schluessel)).size).toBe(2);
  });

  it('ein schon als Einheit geführter Rufname fehlt', () => {
    const zeilen = erwarteteRufnamen(
      [nf({ id: 2, einheit_ids: [40], zusage_rufnamen: ['83-1', '83-2'] })],
      [einheit({ id: 40, name: 'RTW 1', funkrufname: '83-1', nachforderung_id: 2 })],
      JETZT,
    );
    expect(zeilen.map((z) => z.titel)).toEqual(['83-2']);
  });

  it('ohne lesbare Einheiten die ersten Rufnamen bis zur Restmenge, ohne Doppelte', () => {
    const zeilen = erwarteteRufnamen(
      [nf({ id: 2, anzahl: 2, einheit_ids: [40], zusage_rufnamen: ['83-1', ' 83-1 ', '83-2'] })],
      null,
      JETZT,
    );
    expect(zeilen.map((z) => z.titel)).toEqual(['83-1']);
  });
});
