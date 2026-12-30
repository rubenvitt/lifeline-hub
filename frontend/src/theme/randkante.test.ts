import { describe, expect, it } from 'vitest';
import { loeseKantenAuf, NEUER_RAHMEN } from '../test/randkante';
import {
  alarmGrund,
  innenkante,
  kantenbreite,
  kanteneinzug,
  kartenkante,
  randkante,
  stattKante,
  strichkante,
  versalStil,
  wahlGrund,
} from './randkante';

const imNeuen = (wert: unknown) => loeseKantenAuf(String(wert), NEUER_RAHMEN);
const bisher = (wert: unknown) => loeseKantenAuf(String(wert));

describe('randkante: je Rahmen ein Wert (`lebenslinie/AGENTS.md`, „Kein Balken …“)', () => {
  it('bisher steht jede Kante, wie der Aufrufer sie nennt', () => {
    expect(bisher(randkante('#c00'))).toBe('3px solid #c00');
    expect(bisher(randkante('var(--lfh-alarm)', 4))).toBe('4px solid var(--lfh-alarm)');
    expect(bisher(kartenkante('#c00'))).toBe('3px solid #c00');
    expect(bisher(innenkante('#c00', -2))).toBe('inset -2px 0 0 0 #c00');
    expect(bisher(kanteneinzug(8))).toBe('8px');
    expect(bisher(kantenbreite(2))).toBe('2px');
    expect(bisher(strichkante('#c00', 2).background)).toBe('#c00');
    expect(bisher(versalStil('0.08em').textTransform)).toBe('uppercase');
    expect(bisher(versalStil('0.08em').letterSpacing)).toBe('0.08em');
    expect(bisher(alarmGrund('#fff'))).toBe('#fff');
    expect(bisher(wahlGrund())).toBe('transparent');
  });

  it('im neuen Rahmen bleibt keine farbige Kante, kein Einzug und kein gesperrter Satz', () => {
    expect(imNeuen(randkante('#c00'))).toBe('0 solid transparent');
    expect(imNeuen(kartenkante('#c00'))).toBe('1px solid var(--lfh-linie)');
    expect(imNeuen(innenkante('#c00', 6))).toBe('0 0 0 0 transparent');
    expect(imNeuen(kanteneinzug(8))).toBe('0px');
    expect(imNeuen(kantenbreite(2))).toBe('1px');
    expect(imNeuen(strichkante('#c00', 2).width)).toBe('1px');
    expect(imNeuen(strichkante('#c00', 2).background)).toBe('var(--lfh-linie)');
    expect(imNeuen(versalStil('0.08em').textTransform)).toBe('none');
    expect(imNeuen(versalStil('0.08em').letterSpacing)).toBe('normal');
    expect(imNeuen(alarmGrund())).toBe('var(--lfh-alarm-flaeche)');
    expect(imNeuen(wahlGrund())).toBe('var(--lfh-auswahl-flaeche)');
  });

  it('statt der Kante steht ein Zeichen, für Vorlesegeräte leer', () => {
    expect(stattKante('alarm')).toEqual({ 'data-statt-kante': 'alarm' });
    expect(stattKante(null)).toEqual({});
    expect(NEUER_RAHMEN['--lfh-statt-alarm']).toBe("'▲' / ''");
    expect(NEUER_RAHMEN['--lfh-statt-achtung']).toBe("'◆' / ''");
    expect(NEUER_RAHMEN['--lfh-zeichen-achtung']).toBe("'◆' / ''");
  });
});
