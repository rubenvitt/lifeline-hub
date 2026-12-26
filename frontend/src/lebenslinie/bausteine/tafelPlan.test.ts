import { describe, expect, it } from 'vitest';
import { planTafel, verdecktText } from './tafelPlan';

const voll = { breite: 248, isLeer: false };
const leer = (breite: number) => ({ breite, isLeer: true });
const plan = (breite: number, spalten: Parameters<typeof planTafel>[0]['spalten']) =>
  planTafel({ breite, luecke: 12, rand: 136, spalten });

describe('planTafel', () => {
  it('passt alles, plant es nichts: Die Spalten füllen die Tafel von selbst', () => {
    expect(plan(1028, [voll, voll, voll, voll])).toBeNull();
    // Leere stehen nur so breit wie ihr Kopf da und machen Platz.
    expect(plan(1028, [voll, voll, voll, leer(100), leer(120)])).toBeNull();
  });

  it('zeigt sonst nur ganze Spalten, die den Platz neben der Taste füllen', () => {
    const p = plan(970, [voll, voll, voll, voll, voll])!;
    // 970 ohne Taste und Lücke sind 822: drei Spalten zu 266.
    expect(p.breiten).toEqual([266, 266, 266, 266, 266]);
    // Am Ende stehen drei da, nicht zwei und eine Lücke.
    expect(p.seiten).toEqual([
      { von: 0, bis: 2 },
      { von: 2, bis: 4 },
    ]);
    expect(p.rest).toBe(0);
  });

  it('eine leere Spalte behält ihr Maß, die anderen teilen sich den Rest', () => {
    const p = plan(970, [voll, leer(100), voll, voll, voll, voll])!;
    expect(p.seiten[0]).toEqual({ von: 0, bis: 2 });
    expect(p.breiten.slice(0, 3)).toEqual([349, undefined, 349]);
    // Die letzte Seite beginnt an einer ganzen Spalte, der Rest rechts bleibt frei.
    const letzte = p.seiten[p.seiten.length - 1];
    expect(letzte.bis).toBe(5);
    const breite = [349, 100, 349, 266, 266, 266]
      .slice(letzte.von)
      .reduce((summe, b) => summe + b + 12, -12);
    expect(breite + p.rest).toBeCloseTo(822);
  });

  it('an jedem Halt stehen nur ganze Spalten, und die nächste bleibt draußen', () => {
    for (const breite of [560, 700, 970, 1232])
      for (const spalten of [
        Array.from({ length: 9 }, () => voll),
        [voll, leer(90), leer(200), voll, leer(248), voll, voll, leer(60), voll],
        // Einsatzbeginn: Die Abschnitte stehen, noch keine Einheit.
        [180, 130, 130, 130, 130, 130, 130, 130, 130].map(leer),
        // Vorn ein Halt, an dem alles leer ist, dahinter eine gefüllte.
        [leer(240), leer(200), leer(240), leer(200), leer(240), voll, leer(100)],
        [voll, voll, voll, voll, leer(248), leer(248), leer(248), leer(248), leer(90)],
      ]) {
        const p = plan(breite, spalten)!;
        const platz = breite - 148;
        const b = (i: number) => p.breiten[i] ?? spalten[i].breite;
        const letzte = p.seiten[p.seiten.length - 1];
        expect(letzte.bis).toBe(spalten.length - 1);
        for (const seite of p.seiten) {
          const { von, bis } = seite;
          let ende = -12;
          for (let i = von; i <= bis; i++) ende += 12 + b(i);
          expect(ende).toBeLessThanOrEqual(platz + 0.01);
          // Was rechts frei bleibt, hält die nächste draußen; mitten auf einem Halt klafft nichts.
          expect(ende + (seite === letzte ? p.rest : (p.frei[bis] ?? 0))).toBeCloseTo(platz);
          for (let i = von; i < bis; i++) expect(p.frei[i]).toBeUndefined();
        }
        spalten.forEach((_, i) =>
          expect(p.seiten.some(({ von, bis }) => von <= i && i <= bis)).toBe(true),
        );
        expect(p.breiten.every((x) => x === undefined || x >= 248)).toBe(true);
      }
  });
});

describe('verdecktText', () => {
  it('nennt Zahl und Namen, bei vielen nur die ersten drei', () => {
    expect(verdecktText(['Personensuche'])).toEqual({
      zahl: 'noch 1 Abschnitt: ',
      zeilen: [{ name: 'Personensuche', danach: '' }],
      weitere: '',
    });
    const text = (titel: string[]) => {
      const { zahl, zeilen, weitere } = verdecktText(titel);
      return zahl + zeilen.map((z) => z.name + z.danach).join('') + weitere;
    };
    expect(text(['Logistik', 'Personensuche'])).toBe('noch 2 Abschnitte: Logistik, Personensuche');
    // „und 1 weiterer“ sparte nichts.
    expect(text(['A', 'B', 'C', 'D'])).toBe('noch 4 Abschnitte: A, B, C, D');
    expect(text(['A', 'B', 'C', 'D', 'E'])).toBe('noch 5 Abschnitte: A, B, C und 2 weitere');
  });
});
