import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { farbenHell } from '../theme/tokens';
import Verlaufslinie, { hoehenlinien, verlaufsAussage, verlaufsPfad } from './Verlaufslinie';

/** 14:05 Berliner Sommerzeit = 12:05 UTC. */
const ENDE = '2026-09-22T14:05:00+02:00';

const punkt = (minutenVorEnde: number, cm: number) => ({
  zeitpunkt: new Date(Date.parse(ENDE) - minutenVorEnde * 60_000).toISOString(),
  wasserstand_cm: cm,
});

describe('verlaufsPfad (reine Geometrie)', () => {
  it('legt drei Punkte über ein festes 24-h-Fenster, das am jüngsten Punkt endet', () => {
    const g = verlaufsPfad([punkt(1440, 600), punkt(720, 650), punkt(0, 700)], 240, 60);
    expect(g).not.toBeNull();
    // Links (−24 h) der tiefste, rechts (jetzt) der höchste Wert — y wächst nach unten.
    expect(g!.punkte[0].x).toBeCloseTo(0);
    expect(g!.punkte[1].x).toBeCloseTo(120);
    expect(g!.punkte[2].x).toBeCloseTo(240);
    expect(g!.punkte[0].y).toBeGreaterThan(g!.punkte[2].y);
    expect(g!.d.startsWith('M')).toBe(true);
    expect(g!.d.match(/L/g)).toHaveLength(2);
    expect(g!.letzter).toEqual({ x: g!.punkte[2].x, y: g!.punkte[2].y });
    expect(g!.minCm).toBe(600);
    expect(g!.maxCm).toBe(700);
    // Fenster und Skala gehen mit hinaus: Achsen und Höhenlinien rechnen daraus.
    expect(g!.fenster).toEqual({ von: Date.parse(ENDE) - 24 * 60 * 60_000, bis: Date.parse(ENDE) });
    expect(g!.unten).toBeLessThan(600);
    expect(g!.oben).toBeGreaterThan(700);
    expect(g!.yFuer(g!.unten)).toBeCloseTo(60);
    expect(g!.yFuer(g!.oben)).toBeCloseTo(0);
  });

  it('eine kurze Reihe (3 h) steht ehrlich am rechten Rand, nicht über die ganze Breite gedehnt', () => {
    const g = verlaufsPfad([punkt(180, 600), punkt(0, 610)], 240, 60)!;
    expect(g.punkte[0].x).toBeCloseTo(210);
    expect(g.punkte[1].x).toBeCloseTo(240);
  });

  it('eine waagerechte Reihe teilt nicht durch 0 und liegt in der Mitte', () => {
    const g = verlaufsPfad([punkt(60, 500), punkt(0, 500)], 240, 60)!;
    for (const p of g.punkte) {
      expect(Number.isFinite(p.y)).toBe(true);
      expect(p.y).toBeCloseTo(30);
    }
  });

  it('kleine Schwankungen werden nicht zur vollen Höhe aufgeblasen (Mindestspanne)', () => {
    const g = verlaufsPfad([punkt(60, 500), punkt(0, 501)], 240, 60)!;
    const hub = Math.abs(g.punkte[0].y - g.punkte[1].y);
    // Literal: 60 px Höhe / 20 cm Mindestspanne × 1 cm.
    expect(hub).toBeCloseTo(3);
  });

  it('ein einzelner Punkt ist ein Pfad ohne Linie, aber mit Marke', () => {
    const g = verlaufsPfad([punkt(0, 500)], 240, 60)!;
    expect(g.d).toMatch(/^M[\d.]+ [\d.]+$/);
    expect(g.letzter.x).toBeCloseTo(240);
  });

  it('ein Zusatzwert (Prognose) zieht die Spanne mit, damit die Hilfslinie im Bild liegt', () => {
    const g = verlaufsPfad([punkt(60, 600), punkt(0, 610)], 240, 60, 700)!;
    const y = g.yFuer(700);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(60);
    // min/max beschriften die MESSREIHE, nicht die Prognose.
    expect(g.maxCm).toBe(610);
  });

  it('leer oder ohne lesbaren Zeitpunkt → null', () => {
    expect(verlaufsPfad([], 240, 60)).toBeNull();
    expect(verlaufsPfad([{ zeitpunkt: 'kaputt', wasserstand_cm: 1 }], 240, 60)).toBeNull();
  });
});

describe('hoehenlinien', () => {
  const SCHRITTE = [5, 10, 20, 50, 100, 200, 500];
  /** Jede Linie ist ein Vielfaches EINES runden Schritts (oder eines Vielfachen davon). */
  const rund = (linien: number[]) => SCHRITTE.some((s) => linien.every((l) => l % s === 0));

  it('runde Werte im Bereich, der kleinste Schritt mit höchstens vier Linien', () => {
    expect(hoehenlinien(300, 340)).toEqual([300, 320, 340]);
    expect(hoehenlinien(552, 694)).toEqual([600, 650]);
    expect(hoehenlinien(-30, 30)).toEqual([-20, 0, 20]);
  });

  it('die Mindestspanne von 20 cm trägt zwei bis vier Linien', () => {
    expect(hoehenlinien(490, 510)).toEqual([490, 500, 510]);
    expect(hoehenlinien(490.5, 510.5)).toEqual([495, 500, 505, 510]);
  });

  it('gibt kein Schritt zwei bis vier Linien her, wird der dichtere ausgedünnt', () => {
    // Schritt 20 gäbe fünf Linien, Schritt 50 nur eine.
    expect(hoehenlinien(51, 149)).toEqual([60, 100, 140]);
  });

  it('immer zwei bis vier Linien, alle im Bereich und rund', () => {
    for (const [unten, oben] of [
      [0, 20],
      [1, 21.5],
      [-12, 13],
      [51, 149],
      [300, 1300],
      [0, 4000],
      [687.3, 742.9],
      [99.9, 120.1],
    ]) {
      const linien = hoehenlinien(unten, oben);
      expect(linien.length, `${unten}–${oben}`).toBeGreaterThanOrEqual(2);
      expect(linien.length, `${unten}–${oben}`).toBeLessThanOrEqual(4);
      for (const l of linien) {
        expect(l).toBeGreaterThanOrEqual(unten);
        expect(l).toBeLessThanOrEqual(oben);
      }
      expect(rund(linien), `${unten}–${oben}: ${linien.join(', ')}`).toBe(true);
    }
  });

  it('ohne Bereich keine Linie', () => {
    expect(hoehenlinien(5, 5)).toEqual([]);
    expect(hoehenlinien(Number.NaN, 5)).toEqual([]);
  });
});

describe('verlaufsAussage', () => {
  it('trägt Spanne und Richtung in Worten', () => {
    expect(verlaufsAussage(562, 684, 'steigend')).toBe(
      'Verlauf 24 h: 5,62 m bis 6,84 m, zuletzt steigend',
    );
    expect(verlaufsAussage(562, 684, null)).toBe('Verlauf 24 h: 5,62 m bis 6,84 m');
  });
});

describe('<Verlaufslinie>', () => {
  const reihe = [punkt(1440, 562), punkt(720, 600), punkt(0, 684)];

  it('ist ein Bild mit der Aussage als Namen', () => {
    render(<Verlaufslinie punkte={reihe} richtung="steigend" />);
    const bild = screen.getByRole('img', {
      name: 'Verlauf 24 h: 5,62 m bis 6,84 m, zuletzt steigend',
    });
    expect(bild.tagName.toLowerCase()).toBe('svg');
  });

  it('Höhenlinien in runden Schritten, jede mit ihrer Meterangabe links neben dem Bild', () => {
    const { container } = render(<Verlaufslinie punkte={reihe} richtung="steigend" />);
    // Reihe 562–684 cm: die runden Höhen darin sind 6,00 m und 6,50 m.
    const linien = container.querySelectorAll('svg [data-lfh="verlauf-hoehenlinie"]');
    const angaben = Array.from(container.querySelectorAll('[data-lfh="verlauf-hoehe"]'));
    expect(linien).toHaveLength(2);
    expect(angaben.map((a) => a.textContent)).toEqual(['6,50 m', '6,00 m']);
    // Die Aussage des Bilds trägt die Zahlen; die Achse ist für Vorleser stumm.
    for (const a of angaben) expect(a.closest('[aria-hidden="true"]')).not.toBeNull();
  });

  it('die alten Randbeschriftungen entfallen: die Achsen tragen Höhe und Zeit', () => {
    const { container } = render(<Verlaufslinie punkte={reihe} richtung="steigend" />);
    expect(screen.queryByText('−24 h')).toBeNull();
    for (const alt of ['verlauf-max', 'verlauf-min', 'verlauf-ende']) {
      expect(container.querySelector(`[data-lfh="${alt}"]`)).toBeNull();
    }
  });

  it('die Zeitachse zählt in Sechs-Stunden-Schritten nach der Uhr', () => {
    const { container } = render(
      <Verlaufslinie punkte={reihe} richtung="steigend" konv={{ zeitzone: 'Europe/Berlin' }} />,
    );
    // Fenster 21.09. 14:05 bis 22.09. 14:05 Berliner Zeit.
    const achse = container.querySelector('[data-lfh="diagramm-zeitachse"]')!;
    expect(Array.from(achse.querySelectorAll('text')).map((x) => x.textContent)).toEqual([
      '18',
      '00',
      '06',
      '12',
    ]);
  });

  it('am Tageswechsel steht eine senkrechte Linie mit dem Tag, genau bei 00', () => {
    const { container } = render(
      <Verlaufslinie punkte={reihe} richtung="steigend" konv={{ zeitzone: 'Europe/Berlin' }} />,
    );
    const wechsel = container.querySelectorAll('[data-lfh="verlauf-tageswechsel"]');
    expect(wechsel).toHaveLength(1);
    expect(wechsel[0]).toHaveTextContent('22sep26');
    const linie = wechsel[0].querySelector('line')!;
    expect(linie.getAttribute('x1')).toBe(linie.getAttribute('x2'));
    const mitternacht = Array.from(
      container.querySelectorAll('[data-lfh="diagramm-zeitachse"] text'),
    ).find((x) => x.textContent === '00')!;
    expect(Number(linie.getAttribute('x1'))).toBeCloseTo(Number(mitternacht.getAttribute('x')));
  });

  it('ein einziger Punkt und eine waagerechte Reihe ergeben ein Bild mit Achsen', () => {
    for (const punkte of [[punkt(0, 500)], [punkt(600, 500), punkt(0, 500)]]) {
      const { container, unmount } = render(<Verlaufslinie punkte={punkte} richtung={null} />);
      expect(
        screen.getByRole('img', { name: 'Verlauf 24 h: 5,00 m bis 5,00 m' }),
      ).toBeInTheDocument();
      const angaben = container.querySelectorAll('[data-lfh="verlauf-hoehe"]');
      expect(angaben.length).toBeGreaterThanOrEqual(2);
      expect(angaben.length).toBeLessThanOrEqual(4);
      for (const zahl of container.querySelectorAll('svg [x1], svg [y1], svg [cx], svg [cy]')) {
        for (const attr of ['x1', 'y1', 'cx', 'cy']) {
          const v = zahl.getAttribute(attr);
          if (v != null) expect(Number.isFinite(Number(v)), `${attr}=${v}`).toBe(true);
        }
      }
      unmount();
    }
  });

  it('die Prognose-Hilfslinie erscheint nur mit Prognosewert', () => {
    const { container, rerender } = render(<Verlaufslinie punkte={reihe} richtung={null} />);
    expect(container.querySelector('[data-lfh="verlauf-prognose"]')).toBeNull();
    rerender(<Verlaufslinie punkte={reihe} richtung={null} prognoseCm={710} />);
    expect(container.querySelector('[data-lfh="verlauf-prognose"]')).not.toBeNull();
    expect(screen.getByText('Prognose 7,10 m')).toBeInTheDocument();
  });

  it('keine Farbe als einziger Träger: die Linie trägt Textfarbe, keine Status-Rolle', () => {
    // Ohne Theme-Provider ist der Modus hell (`istDunkel` auf antds Vorgabe-Token).
    const { container } = render(<Verlaufslinie punkte={reihe} richtung="steigend" />);
    const linie = container.querySelector('[data-lfh="verlauf-linie"]')!;
    expect(linie.getAttribute('stroke-width')).toBe('2');
    expect(linie.getAttribute('stroke')).toBe(farbenHell.text);
    for (const rolle of [farbenHell.alarm, farbenHell.achtung, farbenHell.bedien]) {
      expect(linie.getAttribute('stroke')).not.toBe(rolle);
    }
  });

  it('der Zeiger liest den nächstgelegenen Messpunkt in der Box ab', () => {
    render(
      <Verlaufslinie punkte={reihe} richtung="steigend" konv={{ zeitzone: 'Europe/Berlin' }} />,
    );
    const svg = screen.getByRole('img');
    // Absichtlich ≠ gezeichnete Breite (480 vor der ersten Messung): ein falscher Maßstab fiele auf.
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 960,
      height: 240,
      right: 960,
      bottom: 240,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    const box = () => document.querySelector('[data-lfh="diagramm-ablesung"]');
    expect(box()).toBeNull();
    // Knapp rechts der Mitte (Pixel 500 von 960 ≈ 250 von 480): der mittlere Punkt,
    // −12 h = 0205 (taktisch, Rolle „kurz“, nicht von heute: mit Tag), 6,00 m.
    fireEvent.pointerMove(svg, { clientX: 500, clientY: 60 });
    expect(box()).toHaveTextContent('2202056,00 m');
    fireEvent.pointerLeave(svg);
    expect(box()).toBeNull();
  });

  it('die Pfeiltasten wandern über die Messpunkte, ← zuerst zum jüngsten', () => {
    render(
      <Verlaufslinie punkte={reihe} richtung="steigend" konv={{ zeitzone: 'Europe/Berlin' }} />,
    );
    const svg = screen.getByRole('img');
    const live = () => document.querySelector('[aria-live="polite"]')!.textContent;
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(live()).toBe('221405: 6,84 m');
    fireEvent.keyDown(svg, { key: 'ArrowLeft' });
    expect(live()).toBe('220205: 6,00 m');
  });

  describe('Kennwerte als Bezüge (LLH-2461)', () => {
    // Skala der Reihe rund 5,52 m bis 6,94 m: Mittelwasser liegt im Bild, die anderen außerhalb.
    const kennwerte = { mnw_cm: 300, mw_cm: 600, mhw_cm: 725 };

    it('ein Kennwert in der Skala ist eine Linie mit Wort und Wert', () => {
      const { container } = render(
        <Verlaufslinie punkte={reihe} richtung="steigend" kennwerte={kennwerte} />,
      );
      const linien = container.querySelectorAll('svg [data-lfh="verlauf-kennwert"]');
      expect(linien).toHaveLength(1);
      expect(linien[0]).toHaveTextContent('Mittelwasser 6,00 m');
      expect(linien[0].querySelector('line')!.getAttribute('stroke-dasharray')).toBe('none');
    });

    it('Kennwerte außerhalb stehen als Randvermerk über und unter dem Bild', () => {
      const { container } = render(
        <Verlaufslinie
          punkte={reihe}
          richtung="steigend"
          kennwerte={{ ...kennwerte, mnw_cm: 114 }}
        />,
      );
      const oben = container.querySelector('[data-lfh="verlauf-kennwert-darueber"]')!;
      const unten = container.querySelector('[data-lfh="verlauf-kennwert-darunter"]')!;
      expect(oben).toHaveTextContent('▲ Mittleres Hochwasser 7,25 m');
      expect(unten).toHaveTextContent('▼ Mittleres Niedrigwasser 1,14 m');
      // Reihenfolge im Dokument: oben vor dem Bild, unten danach.
      const svg = container.querySelector('svg')!;
      expect(oben.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(unten.compareDocumentPosition(svg) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    });

    it('die Kennwerte ziehen die Skala nicht mit', () => {
      const ohne = render(<Verlaufslinie punkte={reihe} richtung="steigend" />);
      const hoehenOhne = Array.from(
        ohne.container.querySelectorAll('[data-lfh="verlauf-hoehe"]'),
      ).map((a) => a.textContent);
      ohne.unmount();
      const mit = render(
        <Verlaufslinie
          punkte={reihe}
          richtung="steigend"
          kennwerte={{ mnw_cm: 50, mhw_cm: 1500 }}
        />,
      );
      expect(
        Array.from(mit.container.querySelectorAll('[data-lfh="verlauf-hoehe"]')).map(
          (a) => a.textContent,
        ),
      ).toEqual(hoehenOhne);
    });

    it('die Aussage nennt die Kennwerte; keine Beschriftung heißt Meldestufe', () => {
      const { container } = render(
        <Verlaufslinie punkte={reihe} richtung="steigend" kennwerte={kennwerte} />,
      );
      expect(
        screen.getByRole('img', {
          name:
            'Verlauf 24 h: 5,62 m bis 6,84 m, zuletzt steigend; Mittleres Niedrigwasser 3,00 m, ' +
            'Mittelwasser 6,00 m, Mittleres Hochwasser 7,25 m',
        }),
      ).toBeInTheDocument();
      expect(container.textContent).not.toMatch(/meldestufe/i);
    });

    it('ohne Kennwerte sieht die Kurve aus wie vorher', () => {
      const { container } = render(
        <Verlaufslinie punkte={reihe} richtung="steigend" kennwerte={{}} />,
      );
      for (const k of [
        'verlauf-kennwert',
        'verlauf-kennwert-darueber',
        'verlauf-kennwert-darunter',
      ]) {
        expect(container.querySelector(`[data-lfh="${k}"]`)).toBeNull();
      }
      expect(
        screen.getByRole('img', { name: 'Verlauf 24 h: 5,62 m bis 6,84 m, zuletzt steigend' }),
      ).toBeInTheDocument();
    });

    it('Prognose und Kennwert an derselben Höhe decken sich nicht', () => {
      const { container } = render(
        <Verlaufslinie
          punkte={reihe}
          richtung={null}
          prognoseCm={600}
          kennwerte={{ mw_cm: 600 }}
        />,
      );
      const yPrognose = Number(
        container.querySelector('[data-lfh="verlauf-prognose"] text')!.getAttribute('y'),
      );
      const yKennwert = Number(
        container.querySelector('[data-lfh="verlauf-kennwert"] text')!.getAttribute('y'),
      );
      expect(Math.abs(yPrognose - yKennwert)).toBeGreaterThanOrEqual(12);
    });
  });

  it('ohne Punkte rendert sie nichts', () => {
    const { container } = render(<Verlaufslinie punkte={[]} richtung={null} />);
    expect(container.firstChild).toBeNull();
  });
});
