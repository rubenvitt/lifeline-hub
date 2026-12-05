import { describe, expect, it } from 'vitest';
import { vorhersageBloecke, vorhersageSumme, type VorhersageStunde } from './vorhersageBloecke';

const STUNDE = 60 * 60_000;
/** 04.12.2026 18:58 UTC; die laufende volle Stunde `H` ist 18:00 UTC. */
const JETZT = Date.UTC(2026, 11, 4, 18, 58);
const H = Date.UTC(2026, 11, 4, 18);

const RUHIG = {
  temperatur_c: 5,
  niederschlag_mm: 1,
  niederschlag_wahrscheinlichkeit: 50,
  wind_kmh: 10,
  boeen_kmh: 20,
  windrichtung_grad: 225,
};

/** `n` Stundeneinträge ab `ab`; `abweichend` überschreibt einzelne Stunden (Index ab 0). */
function reihe(
  n: number,
  abweichend: Record<number, Partial<VorhersageStunde> | null> = {},
  ab = H,
  grund: Partial<VorhersageStunde> = RUHIG,
): VorhersageStunde[] {
  const stunden: VorhersageStunde[] = [];
  for (let i = 0; i < n; i += 1) {
    if (abweichend[i] === null) continue;
    stunden.push({
      zeitpunkt: new Date(ab + i * STUNDE).toISOString(),
      ...grund,
      ...abweichend[i],
    });
  }
  return stunden;
}

const woerter = (b: { marken: { label: string }[] }) => b.marken.map((m) => m.label);

describe('vorhersageBloecke', () => {
  it('acht Blöcke zu drei Stunden ab der laufenden vollen Stunde', () => {
    const b = vorhersageBloecke(reihe(28), JETZT);
    expect(b).toHaveLength(8);
    expect(b[0].beginn).toBe(H);
    expect(b[0].ende).toBe(H + 3 * STUNDE);
    expect(b[7].beginn).toBe(H + 21 * STUNDE);
    expect(b[7].ende).toBe(H + 24 * STUNDE);
  });

  it('Regen, Wahrscheinlichkeit und Böen kommen aus den drei Einträgen NACH dem Blockbeginn', () => {
    // Bright Sky gibt sie für die Stunde VOR dem Zeitstempel an: der Eintrag zum Blockbeginn
    // beschreibt die Stunde davor und darf in keiner Summe auftauchen.
    const b = vorhersageBloecke(
      reihe(28, {
        0: { temperatur_c: 13.6, niederschlag_mm: 99, boeen_kmh: 199, wind_kmh: 77 },
        1: {
          temperatur_c: 12,
          niederschlag_mm: 1,
          niederschlag_wahrscheinlichkeit: 20,
          boeen_kmh: 30,
          wind_kmh: 18,
          windrichtung_grad: 270,
        },
        2: { niederschlag_mm: 2, niederschlag_wahrscheinlichkeit: 95, boeen_kmh: 48 },
        3: { niederschlag_mm: 3.5, niederschlag_wahrscheinlichkeit: 60, boeen_kmh: 40 },
      }),
      JETZT,
    );
    expect(b[0]).toMatchObject({
      temperaturC: 13.6,
      regenMm: 6.5,
      wahrscheinlichkeit: 95,
      windKmh: 18,
      windrichtungGrad: 270,
      boeenKmh: 48,
      marken: [],
    });
    // Der Eintrag H + 3 h ist zugleich der Beginn des zweiten Blocks (Temperatur).
    expect(b[1].temperaturC).toBe(5);
    expect(b[1].regenMm).toBe(3);
  });

  it('fehlt ein Stundenwert mitten in der Reihe, steht in Summe oder Höchstwert nichts, nie eine Teilsumme', () => {
    const b = vorhersageBloecke(
      reihe(28, {
        2: { niederschlag_mm: null, boeen_kmh: undefined },
        3: { boeen_kmh: 70 },
      }),
      JETZT,
    );
    expect(b[0].regenMm).toBeNull();
    expect(b[0].boeenKmh).toBeNull();
    expect(b[0].wahrscheinlichkeit).toBe(50);
    // Die Marke aus einer vorhandenen Stunde bleibt gültig.
    expect(woerter(b[0])).toEqual(['Sturmböen']);
    expect(b[1].regenMm).toBe(3);
  });

  it('fehlt ein ganzer Eintrag mitten in der Reihe, bleibt der Block mit Strichen stehen', () => {
    const b = vorhersageBloecke(reihe(28, { 2: null }), JETZT);
    expect(b).toHaveLength(8);
    expect(b[0].regenMm).toBeNull();
    expect(b[0].temperaturC).toBe(5);
  });

  it('fehlen Einträge am Ende, entfallen die Blöcke, deren Ende die Reihe nicht erreicht', () => {
    // Letzter Eintrag H + 20 h: der Block bis H + 21 h ist unvollständig.
    expect(vorhersageBloecke(reihe(21), JETZT)).toHaveLength(6);
  });

  it('eine Stunde später: 28 Einträge reichen weiter für acht Blöcke, 25 nur für sieben', () => {
    const spaeter = JETZT + STUNDE;
    const mitVorrat = vorhersageBloecke(reihe(28), spaeter);
    expect(mitVorrat).toHaveLength(8);
    expect(mitVorrat[0].beginn).toBe(H + STUNDE);
    expect(vorhersageBloecke(reihe(25), spaeter)).toHaveLength(7);
  });

  it('leer oder nur Vergangenes → keine Blöcke', () => {
    expect(vorhersageBloecke([], JETZT)).toEqual([]);
    expect(vorhersageBloecke(reihe(3, {}, H - 6 * STUNDE), JETZT)).toEqual([]);
  });

  it('Zeitstempel ohne Werte: acht Blöcke nur mit Strichen, keine Marke, kein NaN', () => {
    const b = vorhersageBloecke(reihe(28, {}, H, {}), JETZT);
    expect(b).toHaveLength(8);
    for (const block of b) {
      expect(block).toMatchObject({
        temperaturC: null,
        regenMm: null,
        wahrscheinlichkeit: null,
        windKmh: null,
        windrichtungGrad: null,
        boeenKmh: null,
        marken: [],
      });
    }
    expect(vorhersageSumme(b)).toEqual({ stunden: 24, regenMm: null, staerksteBoe: null });
  });

  it('ein unlesbarer Zeitstempel und ein doppelter stören nicht: der erste Eintrag gilt', () => {
    const stunden = reihe(28, { 1: { niederschlag_mm: 4 } });
    stunden.splice(2, 0, { ...stunden[1], niederschlag_mm: 50 }, { zeitpunkt: 'kaputt' });
    const b = vorhersageBloecke(stunden, JETZT);
    expect(b).toHaveLength(8);
    expect(b[0].regenMm).toBe(6);
  });

  it('am Tag der Zeitumstellung zählen die Blöcke in echter Zeit: acht Blöcke zu je drei Stunden', () => {
    // 24.10.2026 20:30 UTC = 22:30 MESZ; in der Nacht wird die Uhr zurückgestellt.
    const jetzt = Date.UTC(2026, 9, 24, 20, 30);
    const b = vorhersageBloecke(reihe(28, {}, Date.UTC(2026, 9, 24, 20)), jetzt);
    expect(b).toHaveLength(8);
    for (const block of b) expect(block.ende - block.beginn).toBe(3 * STUNDE);
  });

  describe('Marken nach den Warnkriterien des DWD', () => {
    it('je Größe höchstens eine, die höchste erreichte; alarm vor achtung', () => {
      const b = vorhersageBloecke(
        reihe(28, {
          1: { boeen_kmh: 55, niederschlag_mm: 4 },
          2: { boeen_kmh: 95, niederschlag_mm: 26, temperatur_c: -1 },
          3: { boeen_kmh: 70, niederschlag_mm: 16 },
        }),
        JETZT,
      );
      expect(woerter(b[0])).toEqual(['Heftiger Starkregen', 'Schwere Sturmböen', 'Frost']);
      expect(b[0].marken.map((m) => m.rolle)).toEqual(['alarm', 'achtung', 'achtung']);
    });

    it('geprüft wird der Stundenwert, nicht die Summe des Blocks', () => {
      // 3 × 10 mm sind 30 mm in drei Stunden, aber keine Stunde erreicht 15 mm.
      const b = vorhersageBloecke(
        reihe(28, {
          1: { niederschlag_mm: 10 },
          2: { niederschlag_mm: 10 },
          3: { niederschlag_mm: 10 },
        }),
        JETZT,
      );
      expect(b[0].regenMm).toBe(30);
      expect(b[0].marken).toEqual([]);
    });

    it('Frost zählt aus den Temperaturen ZU den Stunden des Blocks, nicht aus der danach', () => {
      const b = vorhersageBloecke(reihe(28, { 3: { temperatur_c: -5 } }), JETZT);
      expect(b[0].marken).toEqual([]);
      expect(woerter(b[1])).toEqual(['Frost']);
    });
  });
});

describe('vorhersageSumme', () => {
  it('Regensumme und stärkste Böe mit ihrem Block über die gezeigten Blöcke', () => {
    const b = vorhersageBloecke(
      reihe(28, { 8: { boeen_kmh: 71 }, 5: { niederschlag_mm: 7.4 } }),
      JETZT,
    );
    const summe = vorhersageSumme(b);
    expect(summe.stunden).toBe(24);
    expect(summe.regenMm).toBeCloseTo(30.4, 6);
    expect(summe.staerksteBoe?.kmh).toBe(71);
    expect(summe.staerksteBoe?.block).toBe(b[2]);
  });

  it('trägt ein Block keinen Wert, trägt auch die Summe keinen', () => {
    const b = vorhersageBloecke(
      reihe(28, { 2: { niederschlag_mm: null, boeen_kmh: null } }),
      JETZT,
    );
    expect(vorhersageSumme(b)).toMatchObject({ regenMm: null, staerksteBoe: null });
  });

  it('weniger Blöcke: die Summe nennt deren Stunden; ohne Blöcke nichts', () => {
    expect(vorhersageSumme(vorhersageBloecke(reihe(21), JETZT)).stunden).toBe(18);
    expect(vorhersageSumme([])).toEqual({ stunden: 0, regenMm: null, staerksteBoe: null });
  });
});
