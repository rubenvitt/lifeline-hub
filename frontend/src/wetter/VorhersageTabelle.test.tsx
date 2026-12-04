import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import VorhersageTabelle, { blockZeit, tagesgruppen } from './VorhersageTabelle';
import { vorhersageSumme, type VorhersageBlock } from './vorhersageBloecke';
import { dwdWarnkriterium } from '../theme/statusFarben';

const BERLIN = { zeitzone: 'Europe/Berlin' };
const STUNDE = 60 * 60_000;
/** 04.12.2026 18:58 UTC = 19:58 in Berlin; die Blöcke beginnen um 19 Uhr. */
const JETZT = Date.UTC(2026, 11, 4, 18, 58);
const H = Date.UTC(2026, 11, 4, 18);

const RUHIG = {
  temperaturC: 5,
  regenMm: 0,
  wahrscheinlichkeit: 10,
  windKmh: 10,
  windrichtungGrad: 180,
  boeenKmh: 20,
  marken: [],
};

/** `n` Blöcke ab 19 Uhr; `abweichend` überschreibt einzelne (Index ab 0). */
function bloecke(
  n: number,
  abweichend: Record<number, Partial<VorhersageBlock>> = {},
): VorhersageBlock[] {
  return Array.from({ length: n }, (_, k) => ({
    beginn: H + 3 * k * STUNDE,
    ende: H + 3 * (k + 1) * STUNDE,
    ...RUHIG,
    ...abweichend[k],
  }));
}

function zeige(b: VorhersageBlock[], schmal = false) {
  return render(
    <VorhersageTabelle
      bloecke={b}
      summe={vorhersageSumme(b)}
      jetzt={JETZT}
      konv={BERLIN}
      schmal={schmal}
    />,
  );
}

const tabelle = () => screen.getByRole('table', { name: 'Vorhersage je drei Stunden' });
const kopf = () =>
  within(tabelle().querySelector('thead') as HTMLElement)
    .getAllByRole('columnheader')
    .map((th) => th.textContent?.replace(/\s+/g, ' ').trim());
const zeilen = (c: HTMLElement) =>
  Array.from(c.querySelectorAll<HTMLElement>('[data-lfh="wetter-block"]'));
const zellen = (zeile: HTMLElement) =>
  Array.from(zeile.children).map((z) => z.textContent?.replace(/\s+/g, ' ').trim());
const balken = (zeile: HTMLElement) =>
  Array.from(zeile.querySelectorAll<HTMLElement>('[data-lfh="wetter-balken"]'));

describe('VorhersageTabelle', () => {
  it('ist eine benannte Tabelle mit sieben Spaltenköpfen, die Einheit im Kopf', () => {
    zeige(bloecke(8));
    expect(kopf()).toEqual([
      'Zeit',
      'Temperatur °C',
      'Regen mm in 3 h',
      'Wahrsch. %',
      'Wind aus · km/h',
      'Böen km/h, stärkste',
      'Warnkriterium',
    ]);
  });

  it('jede Zeile trägt ihre Zeit als Zeilenkopf: „19–22“, über Mitternacht „22–01“', () => {
    const { container } = zeige(bloecke(8));
    const koepfe = zeilen(container).map((z) => within(z).getByRole('rowheader').textContent);
    expect(koepfe).toEqual([
      '19–22',
      '22–01',
      '01–04',
      '04–07',
      '07–10',
      '10–13',
      '13–16',
      '16–19',
    ]);
  });

  it('in der Zelle steht nur die Zahl, deutsch geschrieben; der Wind mit seiner Richtung', () => {
    const { container } = zeige(
      bloecke(8, {
        0: {
          temperaturC: 13.6,
          regenMm: 1.2,
          wahrscheinlichkeit: 60,
          windKmh: 18.4,
          windrichtungGrad: 225,
          boeenKmh: 34,
        },
        1: { temperaturC: -0.4 },
      }),
    );
    const [erste, zweite] = zeilen(container);
    expect(zellen(erste)).toEqual(['19–22', '13,6', '1,2', '60', 'SW 18', '34', '']);
    expect(zellen(zweite)[1]).toBe('−0,4');
  });

  it('ein fehlender Wert ist ein Strich, nie eine 0', () => {
    const { container } = zeige(
      bloecke(8, {
        0: {
          temperaturC: null,
          regenMm: null,
          wahrscheinlichkeit: null,
          windKmh: null,
          windrichtungGrad: null,
          boeenKmh: null,
        },
        1: { windrichtungGrad: null },
        2: { windKmh: null },
      }),
    );
    const [erste, zweite, dritte] = zeilen(container);
    expect(zellen(erste)).toEqual(['19–22', '—', '—', '—', '—', '—', '']);
    // Wind ohne Richtung: nur die Zahl. Ein Strich davor läse sich wie ein Minus.
    expect(zellen(zweite)[4]).toBe('10');
    expect(zellen(dritte)[4]).toBe('S —');
  });

  it('der Tag steht als Zwischenzeile; „22–01“ gehört zum Tag seines Beginns', () => {
    const { container } = zeige(bloecke(8));
    const folge = Array.from(
      container.querySelectorAll<HTMLElement>('[data-lfh="wetter-tag"], [data-lfh="wetter-block"]'),
    ).map((z) =>
      z.dataset.lfh === 'wetter-tag'
        ? z.textContent?.replace(/\s+/g, ' ').trim()
        : within(z).getByRole('rowheader').textContent,
    );
    expect(folge.slice(0, 5)).toEqual([
      'Heute 04dez26',
      '19–22',
      '22–01',
      'Morgen 05dez26',
      '01–04',
    ]);
    expect(container.querySelectorAll('[data-lfh="wetter-tag"]')).toHaveLength(2);
  });

  it('die Tageszeile ist der Kopf ihrer Zeilengruppe, nicht einer Spalte', () => {
    const { container } = zeige(bloecke(8));
    const tag = container.querySelector('[data-lfh="wetter-tag"] th') as HTMLElement;
    expect(tag.getAttribute('scope')).toBe('rowgroup');
    expect(tag.closest('tbody')?.querySelectorAll('[data-lfh="wetter-block"]')).toHaveLength(2);
  });

  it('bürgerliche Zeit: der Tag als Datum', () => {
    const b = bloecke(2);
    render(
      <VorhersageTabelle
        bloecke={b}
        summe={vorhersageSumme(b)}
        jetzt={JETZT}
        konv={{ zeitzone: 'Europe/Berlin', zeitdarstellung: 'datum_uhrzeit' }}
        schmal={false}
      />,
    );
    expect(screen.getByText('04.12.26')).toBeInTheDocument();
  });

  it('eine Marke steht mit ihrem Wort in der Zeile des Blocks', () => {
    const { container } = zeige(
      bloecke(8, {
        2: { boeenKmh: 71, marken: [dwdWarnkriterium.sturmboeen, dwdWarnkriterium.frost] },
      }),
    );
    const dritte = zeilen(container)[2];
    expect(within(dritte).getByText('Sturmböen')).toBeInTheDocument();
    expect(within(dritte).getByText('Frost')).toBeInTheDocument();
    expect(within(zeilen(container)[0]).queryByText('Sturmböen')).toBeNull();
  });

  it('Marken tragen Wörter: ihre Zelle steht in der Textschrift, nicht in der Zahlenschrift', () => {
    const marken = { 1: { marken: [dwdWarnkriterium.sturmboeen] } };
    const breit = zeige(bloecke(8, marken));
    const zeile = zeilen(breit.container)[1];
    const zahl = (zeile.children[1] as HTMLElement).style.fontFamily;
    const wind = (zeile.children[4] as HTMLElement).style.fontFamily;
    expect(zahl).not.toBe(wind);
    expect((zeile.children[6] as HTMLElement).style.fontFamily).toBe(wind);
    breit.unmount();
    const schmal = zeige(bloecke(8, marken), true);
    const folge = schmal.container.querySelector('[data-lfh="wetter-block-marken"] td');
    expect((folge as HTMLElement).style.fontFamily).toBe(wind);
  });

  describe('für Vorleser', () => {
    const MARKE = { 1: { marken: [dwdWarnkriterium.sturmboeen] } };

    it('die Folgezeile der Marken nennt „Warnkriterium“ und gehört zum Zeilenkopf ihres Blocks', () => {
      const { container } = zeige(bloecke(8, MARKE), true);
      const zelle = container.querySelector('[data-lfh="wetter-block-marken"] td') as HTMLElement;
      const kopfId = within(zeilen(container)[1]).getByRole('rowheader').id;
      expect(kopfId).not.toBe('');
      expect(zelle.getAttribute('headers')).toBe(kopfId);
      expect(zelle.textContent).toMatch(/^Warnkriterium:/);
      // Jeder Block hat seine eigene Kennung.
      const ids = zeilen(container).map((z) => within(z).getByRole('rowheader').id);
      expect(new Set(ids).size).toBe(8);
    });

    it('die kurzen Köpfe am Handy tragen ihren vollen Namen', () => {
      zeige(bloecke(8), true);
      const namen = within(tabelle().querySelector('thead') as HTMLElement)
        .getAllByRole('columnheader')
        .map((th) => th.getAttribute('aria-label'));
      expect(namen).toEqual([
        null,
        'Temperatur in °C',
        'Regen in mm in 3 h',
        'Regenwahrscheinlichkeit in %',
        'Wind: Richtung und km/h',
        'Stärkste Böe in km/h',
      ]);
    });

    it('„Wahrsch.“ ist ausgeschrieben benannt', () => {
      zeige(bloecke(8));
      expect(
        screen.getByRole('columnheader', { name: 'Regenwahrscheinlichkeit in %' }),
      ).toBeInTheDocument();
    });
  });

  describe('Tag der Zeitumstellung', () => {
    const reihe = (ab: number): VorhersageBlock[] =>
      Array.from({ length: 8 }, (_, k) => ({
        beginn: ab + 3 * k * STUNDE,
        ende: ab + 3 * (k + 1) * STUNDE,
        ...RUHIG,
      }));

    it('Herbst: die Beschriftung folgt der Uhr, kein Block fehlt, der Tag wechselt einmal', () => {
      // 24.10.2026 22:00 MESZ; um 03:00 wird auf 02:00 zurückgestellt.
      const ab = Date.UTC(2026, 9, 24, 20);
      const b = reihe(ab);
      expect(b.map((x) => blockZeit(x, BERLIN))).toEqual([
        '22–01',
        '01–03',
        '03–06',
        '06–09',
        '09–12',
        '12–15',
        '15–18',
        '18–21',
      ]);
      const gruppen = tagesgruppen(b, ab + 30 * 60_000, BERLIN);
      expect(gruppen.map((g) => [g.wort, g.bloecke.length])).toEqual([
        ['Heute', 1],
        ['Morgen', 7],
      ]);
    });

    it('Frühjahr: die übersprungene Stunde verlängert die Beschriftung, nicht den Block', () => {
      // 28.03.2026 21:00 MEZ; um 02:00 wird auf 03:00 vorgestellt.
      const ab = Date.UTC(2026, 2, 28, 20);
      const b = reihe(ab);
      expect(b.map((x) => blockZeit(x, BERLIN)).slice(0, 3)).toEqual(['21–00', '00–04', '04–07']);
      expect(tagesgruppen(b, ab, BERLIN).map((g) => g.bloecke.length)).toEqual([1, 7]);
    });
  });

  describe('Balken auf fester Skala', () => {
    it('Regen: halb bei 20 mm, voll und nicht darüber bei 60 mm', () => {
      const { container } = zeige(bloecke(8, { 0: { regenMm: 20 }, 1: { regenMm: 60 } }));
      const [erste, zweite] = zeilen(container);
      expect(balken(erste)[0].style.width).toBe('50%');
      expect(balken(zweite)[0].style.width).toBe('100%');
    });

    it('Böen: halb bei 60 km/h; der Balken ist Schmuck neben der Zahl', () => {
      const { container } = zeige(bloecke(8, { 0: { boeenKmh: 60 } }));
      const b = balken(zeilen(container)[0])[1];
      expect(b.style.width).toBe('50%');
      expect(b.closest('[aria-hidden="true"]')).not.toBeNull();
    });

    it('ohne Wert kein Balken', () => {
      const { container } = zeige(bloecke(8, { 0: { regenMm: null, boeenKmh: null } }));
      expect(balken(zeilen(container)[0])).toHaveLength(0);
      expect(balken(zeilen(container)[1])).toHaveLength(2);
    });
  });

  describe('Fußzeile', () => {
    const fuss = (c: HTMLElement) => c.querySelector('[data-lfh="wetter-summe"]') as HTMLElement;

    it('nennt die Stunden, die Regensumme und die stärkste Böe mit ihrem Block', () => {
      const { container } = zeige(bloecke(8, { 0: { regenMm: 7.4 }, 2: { boeenKmh: 71 } }));
      expect(zellen(fuss(container))).toEqual(['24 h', '', '7,4', '', '', '71 · 01–04', '']);
      expect(within(fuss(container)).getByRole('rowheader')).toHaveTextContent('24 h');
    });

    it('bei sechs Blöcken „18 h“', () => {
      const { container } = zeige(bloecke(6));
      expect(zellen(fuss(container))[0]).toBe('18 h');
    });

    it('trägt ein Block keinen Wert, steht auch hier ein Strich', () => {
      const { container } = zeige(bloecke(8, { 3: { regenMm: null, boeenKmh: null } }));
      expect(zellen(fuss(container))).toEqual(['24 h', '', '—', '', '', '—', '']);
    });
  });

  it('nennt unter der Tabelle, was eine Marke ist und was nicht', () => {
    zeige(bloecke(8));
    expect(
      screen.getByText(
        'Marke: ein Stundenwert der Vorhersage erreicht ein Warnkriterium des Deutschen Wetterdienstes. Das ist keine amtliche Warnung.',
      ),
    ).toBeInTheDocument();
  });

  describe('Rahmen zu schmal für die Spalte „Warnkriterium“ (Tablet hochkant)', () => {
    afterEach(() => vi.restoreAllMocks());

    /** Der Rahmen misst `breite` px; jsdom kennt sonst kein Layout. */
    function rahmenBreite(breite: number) {
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        width: breite,
      } as DOMRect);
    }

    const MIT_MARKEN = {
      1: { marken: [dwdWarnkriterium.extrem_heftiger_starkregen, dwdWarnkriterium.strenger_frost] },
    };

    it('unter 800 px: die vollen Köpfe ohne „Warnkriterium“, die Marken in der Folgezeile', () => {
      rahmenBreite(628);
      const { container } = zeige(bloecke(8, MIT_MARKEN));
      expect(kopf()).toEqual([
        'Zeit',
        'Temperatur °C',
        'Regen mm in 3 h',
        'Wahrsch. %',
        'Wind aus · km/h',
        'Böen km/h, stärkste',
      ]);
      const markenZeilen = container.querySelectorAll<HTMLElement>(
        '[data-lfh="wetter-block-marken"]',
      );
      expect(markenZeilen).toHaveLength(1);
      expect(markenZeilen[0].previousElementSibling).toBe(zeilen(container)[1]);
      expect(markenZeilen[0].querySelector('td')?.getAttribute('colspan')).toBe('6');
      expect(within(markenZeilen[0]).getByText('Extrem heftiger Starkregen')).toBeInTheDocument();
      expect(zellen(zeilen(container)[1])).toHaveLength(6);
      // Die Fußzeile folgt den sechs Spalten.
      expect(
        zellen(container.querySelector('[data-lfh="wetter-summe"]') as HTMLElement),
      ).toHaveLength(6);
    });

    it('ab 800 px: sieben Spalten, die Marken in der Zeile', () => {
      rahmenBreite(800);
      const { container } = zeige(bloecke(8, MIT_MARKEN));
      expect(kopf()).toHaveLength(7);
      expect(container.querySelectorAll('[data-lfh="wetter-block-marken"]')).toHaveLength(0);
      expect(within(zeilen(container)[1]).getByText('Strenger Frost')).toBeInTheDocument();
    });

    it('am Handy bleibt die schmale Fassung, auch wenn der Rahmen breit misst', () => {
      rahmenBreite(900);
      zeige(bloecke(8, MIT_MARKEN), true);
      expect(kopf()).toEqual(['Zeit', '°C', 'mm', '%', 'Wind', 'Böen']);
    });
  });

  describe('schmal (Handy)', () => {
    it('sechs kurze Spaltenköpfe, keine Spalte „Warnkriterium“', () => {
      zeige(bloecke(8), true);
      expect(kopf()).toEqual(['Zeit', '°C', 'mm', '%', 'Wind', 'Böen']);
    });

    it('die Marken eines Blocks stehen in einer eigenen Zeile direkt darunter', () => {
      const { container } = zeige(
        bloecke(8, {
          1: {
            marken: [
              dwdWarnkriterium.extrem_heftiger_starkregen,
              dwdWarnkriterium.orkanartige_boeen,
              dwdWarnkriterium.strenger_frost,
            ],
          },
        }),
        true,
      );
      const markenZeilen = container.querySelectorAll<HTMLElement>(
        '[data-lfh="wetter-block-marken"]',
      );
      expect(markenZeilen).toHaveLength(1);
      expect(markenZeilen[0].previousElementSibling).toBe(zeilen(container)[1]);
      expect(markenZeilen[0].querySelector('td')?.getAttribute('colspan')).toBe('6');
      expect(within(markenZeilen[0]).getByText('Extrem heftiger Starkregen')).toBeInTheDocument();
      expect(within(markenZeilen[0]).getByText('Strenger Frost')).toBeInTheDocument();
      expect(zellen(zeilen(container)[1])).toHaveLength(6);
    });

    it('Zellen und Fußzeile wie in der breiten Fassung, der Satz steht da', () => {
      const { container } = zeige(bloecke(8, { 0: { regenMm: 20, boeenKmh: 71 } }), true);
      expect(zellen(zeilen(container)[0])).toEqual(['19–22', '5,0', '20,0', '10', 'S 10', '71']);
      expect(balken(zeilen(container)[0])[0].style.width).toBe('50%');
      expect(zellen(container.querySelector('[data-lfh="wetter-summe"]') as HTMLElement)).toEqual([
        '24 h',
        '',
        '20,0',
        '',
        '',
        '71 · 19–22',
      ]);
      expect(screen.getByText(/Das ist keine amtliche Warnung\./)).toBeInTheDocument();
    });
  });
});
