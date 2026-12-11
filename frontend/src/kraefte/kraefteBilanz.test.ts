import { describe, expect, it } from 'vitest';
import type { Einheit, EinsatzPersonal } from '../api/types';
import type { PersonPerioden } from '../api/types';
import { bilanzFehler } from '../components/instrument/diagramm/bilanzKern';
import { baueKraeftebild } from './kraeftebild';
import { kraefteBilanz } from './kraefteBilanz';

const eh = (id: number, aufgeloest = false) =>
  ({
    id,
    einsatz_id: 1,
    abschnitt_id: null,
    ueber_einheit_id: null,
    name: `E${id}`,
    sortier: id,
    soll: null,
    ist: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    ist_kumuliert: { fuehrer: 0, unterfuehrer: 0, mannschaft: 0 },
    personal_mitglieder: [],
    fahrzeug_mitglieder: [],
    material_mitglieder: [],
    sprechgruppen: [],
    verbindungen: [],
    status: { quelle: 'ohne', verteilung: [] },
    aufgeloest_at: aufgeloest ? '2026-12-10 12:00:00' : null,
  }) as unknown as Einheit;

const p = (id: number, einheit_id: number | null, beendet = false) =>
  ({
    id,
    einsatz_id: 1,
    einheit_id,
    name: `P${id}`,
    staerke_position: id % 3 === 0 ? null : 'mannschaft',
    status_kategorie: 'gebunden',
    beendet_at: beendet ? '2026-12-10 13:00:00' : null,
    beendet_als: beendet ? 'entlassen' : null,
  }) as unknown as EinsatzPersonal;

const T = (hhmm: string) => `2026-12-10 ${hhmm}:00`;
const BIS = Date.parse('2026-12-10T14:00:00Z');

const perioden: PersonPerioden[] = [
  // 1: eingetroffen, offen → vor Ort
  {
    personal_id: 1,
    perioden: [{ anker: 'alarmierung', beginn_at: T('08:00'), eintreffen_at: T('08:30') }],
  },
  // 2: alarmiert, noch nicht da
  { personal_id: 2, perioden: [{ anker: 'alarmierung', beginn_at: T('13:00') }] },
  // 3: erste Schicht abgelöst, zweite vor Ort (zählt einmal, nach der letzten Periode)
  {
    personal_id: 3,
    perioden: [
      { anker: 'eintreffen', beginn_at: T('07:00'), ende_art: 'abloesung', ende_at: T('10:00') },
      { anker: 'eintreffen', beginn_at: T('12:00') },
    ],
  },
  // 4: abgelöst, noch disponiert
  {
    personal_id: 4,
    perioden: [
      { anker: 'eintreffen', beginn_at: T('07:00'), ende_art: 'abloesung', ende_at: T('11:00') },
    ],
  },
  // 5: beginnt erst nach dem Stand → noch ohne Zeitachse
  { personal_id: 5, perioden: [{ anker: 'alarmierung', beginn_at: T('15:00') }] },
];

describe('kraefteBilanz', () => {
  // Einheit 30 ist aufgelöst, 99 unbekannt, 6 und 7 Einzelkräfte; 8 und 9 entlassen.
  const aktiv = [p(1, 10), p(2, 10), p(3, 20), p(4, 30), p(5, 99), p(6, null), p(7, null)];
  const entlassen = [p(8, 10, true), p(9, null, true)];

  it('endet genau auf der Kachel „Kräfte“ (aktive Personen der Disposition)', () => {
    const kachel = baueKraeftebild([], [eh(10), eh(20), eh(30, true)], aktiv, [], []).verdichtung
      .staerke.gesamt;
    const s = kraefteBilanz(aktiv, entlassen, perioden, BIS);
    expect(s.map((x) => [x.wort, x.wert])).toEqual([
      ['geführt', 9],
      ['entlassen', 2],
      ['im Einsatz', kachel],
    ]);
    expect(kachel).toBe(7);
    expect(bilanzFehler(s)).toBeNull();
  });

  it('teilt die Endsäule nach der letzten Periode zum Stand', () => {
    const s = kraefteBilanz(aktiv, entlassen, perioden, BIS);
    const ende = s[s.length - 1];
    expect(ende.teile?.map((t) => [t.wort, t.wert])).toEqual([
      ['vor Ort', 2],
      ['alarmiert', 1],
      ['abgelöst', 1],
      ['ohne Zeitachse', 3],
    ]);
  });

  it('ohne Perioden (Zeitachse nicht frei) bleibt die Endsäule ungeteilt', () => {
    const s = kraefteBilanz(aktiv, entlassen, null, BIS);
    expect(s[s.length - 1].teile).toBeUndefined();
  });

  it('entlassene Einträge in der aktiven Liste zählen nicht doppelt', () => {
    const s = kraefteBilanz([...aktiv, p(8, 10, true)], entlassen, null, BIS);
    expect(s.map((x) => x.wert)).toEqual([9, 2, 7]);
  });
});
