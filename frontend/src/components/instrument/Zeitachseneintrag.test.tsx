import { ConfigProvider, theme } from 'antd';
import type { ReactNode } from 'react';
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { stilBisher, stilNeu } from '../../test/randkante';
import { renderMitProviders } from '../../test/utils';
import { setzeViewportBreite, setzeViewportHoehe } from '../../test/viewport';
import {
  antdToken,
  etbTypFarbenDunkel,
  etbTypFarbenHell,
  farbenDunkel,
  farbenHell,
} from '../../theme/tokens';
import Zeitachseneintrag, {
  hinweisFarbe,
  zeilenGrund,
  zeitachsenAufbau,
  zeitachsenRinne,
} from './Zeitachseneintrag';

function kante(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[data-lfh="typkante"]')!;
}

describe('Zeitachseneintrag', () => {
  it('Typ als Kante + Wort: Kante aria-hidden, Wort ist Text', () => {
    const { container } = renderMitProviders(
      <Zeitachseneintrag zeit="14:06" nr="Nr. 409" typ="anordnung" typwort="Anordnung" meta="ELW 1">
        Abschnitt Nord verlegt zwei Trupps.
      </Zeitachseneintrag>,
    );
    expect(kante(container)).toHaveAttribute('aria-hidden', 'true');
    expect(kante(container)).toHaveStyle({ background: etbTypFarbenHell.anordnung.kante });
    expect(screen.getByText('Anordnung')).toHaveStyle({
      color: etbTypFarbenHell.anordnung.wort,
      textTransform: 'uppercase',
    });
    expect(screen.getByText('14:06')).toBeInTheDocument();
    expect(screen.getByText('Nr. 409')).toBeInTheDocument();
    expect(screen.getByText('Abschnitt Nord verlegt zwei Trupps.')).toBeInTheDocument();
  });

  it('liest die Typfarbe im aktiven Modus', () => {
    const { container } = renderMitProviders(
      <ConfigProvider theme={{ algorithm: theme.darkAlgorithm, token: antdToken(farbenDunkel) }}>
        <Zeitachseneintrag zeit="13:47" typ="entscheidung" typwort="Entscheidung">
          x
        </Zeitachseneintrag>
      </ConfigProvider>,
    );
    expect(kante(container)).toHaveStyle({ background: etbTypFarbenDunkel.entscheidung.kante });
  });

  it('ein eigenes Farbpaar schlägt den Typ', () => {
    const { container } = renderMitProviders(
      <Zeitachseneintrag
        zeit="1"
        typ="meldung"
        farben={{ kante: 'rgb(1, 2, 3)', wort: 'rgb(4, 5, 6)' }}
        typwort="Auftrag"
      >
        x
      </Zeitachseneintrag>,
    );
    expect(stilBisher(kante(container), 'background')).toBe('rgb(1, 2, 3)');
    // Im neuen Rahmen trägt nur das Typwort die Farbe, der Strich ist eine Trennlinie.
    expect(stilNeu(kante(container), 'background')).toBe('var(--lfh-linie)');
    expect(stilNeu(kante(container), 'width')).toBe('1px');
    expect(screen.getByText('Auftrag')).toHaveStyle({ color: 'rgb(4, 5, 6)' });
  });

  it('leise: Text gedämpft und eine Stufe kleiner, ohne Tönung (LLH-1106)', () => {
    const { container } = renderMitProviders(
      <Zeitachseneintrag zeit="1402" typ="system" typwort="System" leise>
        Person R-012 erfasst
      </Zeitachseneintrag>,
    );
    const text = screen.getByText('Person R-012 erfasst');
    expect(text.style.fontSize).toBe('12px');
    expect(text.style.color).toBe(hexZuRgb(farbenHell.gedaempft));
    expect(container.querySelector('[data-leise="true"]')).not.toBeNull();
    // Ohne `leise` der Lauftext in text2 und 13 px.
    renderMitProviders(
      <Zeitachseneintrag zeit="1403" typ="meldung" typwort="Meldung">
        Lage ruhig
      </Zeitachseneintrag>,
    );
    expect(screen.getByText('Lage ruhig').style.fontSize).toBe('13px');
  });

  it('Zeilentönung färbt die ganze Zeile; ohne Tönung transparent', () => {
    expect(zeilenGrund(farbenHell)).toBe('transparent');
    expect(zeilenGrund(farbenHell, 'berichtigung')).toBe(farbenHell.berichtigungZeile);
    expect(zeilenGrund(farbenDunkel, 'luecke')).toBe(farbenDunkel.lueckeZeile);
    expect(zeilenGrund(farbenDunkel, 'problem')).toBe(farbenDunkel.problemZeile);
  });

  it('reicht Attribute durch — die Datensicht-Marke muss am Eintrag stehen können', () => {
    renderMitProviders(
      <Zeitachseneintrag
        zeit="1"
        typwort="System"
        data-lfh="datensicht-karte"
        className="zeile-markiert"
        als="li"
      >
        x
      </Zeitachseneintrag>,
    );
    const li = document.querySelector('li[data-lfh="datensicht-karte"]');
    expect(li).not.toBeNull();
    expect(li).toHaveClass('zeile-markiert');
  });

  it('Hinweis, Verfasser, Weg und Aktionen erscheinen nur, wenn übergeben', () => {
    const { rerender } = renderMitProviders(
      <Zeitachseneintrag zeit="1" typwort="Lage">
        x
      </Zeitachseneintrag>,
    );
    expect(screen.queryByRole('button')).toBeNull();
    rerender(
      <Zeitachseneintrag
        zeit="1"
        typwort="Lage"
        hinweis="Grundeintrag anzeigen ›"
        hinweisTon="alarm"
        verfasser="Vitt · S2"
        weg="Funk"
        aktionen={<button type="button">Aktionen zu Eintrag 1</button>}
      >
        x
      </Zeitachseneintrag>,
    );
    expect(screen.getByText('Grundeintrag anzeigen ›')).toHaveStyle({
      color: farbenHell.alarmText,
    });
    expect(screen.getByText('Vitt · S2')).toBeInTheDocument();
    expect(screen.getByText('Funk')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aktionen zu Eintrag 1' })).toBeInTheDocument();
    expect(hinweisFarbe(farbenHell, 'schwach')).toBe(farbenHell.schwach);
  });
});

describe('zeitachsenRinne', () => {
  // Literale statt Rücklesen aus dem Token (frontend/AGENTS.md): handschuh = 26 / 16.
  const handschuh = { padding: 26, paddingSM: 16 };
  it('unter md die kleine Rinne — der Text braucht die Breite', () => {
    expect(zeitachsenRinne(handschuh, true)).toBe(16);
  });
  it('ab md die volle Rinne des Entwurfs', () => {
    expect(zeitachsenRinne(handschuh, false)).toBe(26);
  });
});

describe('zeitachsenAufbau (LFH-958)', () => {
  // Literale statt Rücklesen aus dem Token: kompakt 30, komfortabel 48, Handschuh 72; antd ohne
  // Dichte-Token 32.
  it.each([
    [30, 'zeile'],
    [32, 'zeile'],
    [48, 'spalte'],
    [72, 'spalte'],
  ] as const)('controlHeight %i → %s', (hoehe, aufbau) => {
    expect(zeitachsenAufbau({ controlHeight: hoehe })).toBe(aufbau);
  });
});

describe('Zeitachseneintrag: Aufbau je Dichte (LFH-958)', () => {
  const VERFASSER = 'Administrator · EL';

  function zeile(zusatz: { aktionen?: ReactNode } = {}) {
    return (
      <Zeitachseneintrag
        zeit="14:06"
        nr="Nr. 409"
        typ="meldung"
        typwort="Meldung"
        meta="ELW 1 → FüKw"
        verfasser={VERFASSER}
        weg="Funk"
        menue={<button type="button">Aktionen zu Eintrag 409</button>}
        {...zusatz}
      >
        Pegel steigt.
      </Zeitachseneintrag>
    );
  }

  function kopfzeile() {
    return screen.getByText('Meldung').parentElement!;
  }

  it('kompakt: Verfasser, Weg und Menü stehen in der Kopfzeile, keine Metaspalte', () => {
    const { container } = renderMitProviders(
      <ConfigProvider theme={{ token: { controlHeight: 30 } }}>{zeile()}</ConfigProvider>,
    );
    const kopf = kopfzeile();
    const verfasser = screen.getByText(VERFASSER);
    expect(kopf).toContainElement(verfasser);
    expect(kopf).toContainElement(screen.getByText('Funk'));
    expect(kopf).toContainElement(screen.getByRole('button', { name: 'Aktionen zu Eintrag 409' }));
    expect(container.querySelector('[data-lfh="metaspalte"]')).toBeNull();
    // Einzeilig mit Auslassung, der volle Name als Titel.
    expect(verfasser).toHaveAttribute('title', VERFASSER);
    expect(verfasser).toHaveStyle({ whiteSpace: 'nowrap', textOverflow: 'ellipsis' });
  });

  it('kompakt: Text-Aktionen bleiben rechts, ohne Verfasser darüber', () => {
    const { container } = renderMitProviders(
      <ConfigProvider theme={{ token: { controlHeight: 30 } }}>
        {zeile({ aktionen: <button type="button">Erneut senden</button> })}
      </ConfigProvider>,
    );
    const spalte = container.querySelector('[data-lfh="metaspalte"]')!;
    expect(spalte).toContainElement(screen.getByRole('button', { name: 'Erneut senden' }));
    expect(spalte).not.toContainElement(screen.getByText(VERFASSER));
  });

  it('kompakt: ein bedienbarer Verfasser bleibt mit dem Weg in der Spalte', () => {
    const { container } = renderMitProviders(
      <ConfigProvider theme={{ token: { controlHeight: 30 } }}>
        <Zeitachseneintrag
          zeit="14:06"
          typwort="Meldung"
          verfasser={<a href="#anrufer">Anrufer 3</a>}
          weg="Telefon"
          menue={<button type="button">Aktionen zu Eintrag 1</button>}
        >
          x
        </Zeitachseneintrag>
      </ConfigProvider>,
    );
    const spalte = container.querySelector('[data-lfh="metaspalte"]')!;
    expect(spalte).toContainElement(screen.getByRole('link', { name: 'Anrufer 3' }));
    expect(spalte).toContainElement(screen.getByText('Telefon'));
    // Das Menü steht trotzdem in der Kopfzeile.
    expect(kopfzeile()).toContainElement(
      screen.getByRole('button', { name: 'Aktionen zu Eintrag 1' }),
    );
  });

  it('kompakt: der Text hält dem Menüknopf die Breite frei', () => {
    renderMitProviders(
      <ConfigProvider theme={{ token: { controlHeight: 30 } }}>{zeile()}</ConfigProvider>,
    );
    expect(screen.getByText('Pegel steigt.')).toHaveStyle({ paddingInlineEnd: '30px' });
  });

  it.each([48, 72])(
    'controlHeight %i: Verfasser, Weg und Menü in der Spalte rechts, wie bisher',
    (hoehe) => {
      const { container } = renderMitProviders(
        <ConfigProvider theme={{ token: { controlHeight: hoehe } }}>{zeile()}</ConfigProvider>,
      );
      const spalte = container.querySelector('[data-lfh="metaspalte"]')!;
      expect(spalte).toContainElement(screen.getByText(VERFASSER));
      expect(spalte).toContainElement(screen.getByText('Funk'));
      expect(spalte).toContainElement(
        screen.getByRole('button', { name: 'Aktionen zu Eintrag 409' }),
      );
      expect(kopfzeile()).not.toContainElement(screen.getByText(VERFASSER));
    },
  );
  it.each([48, 72])(
    'controlHeight %i: trägt die Spalte eine Aktion, steht das Menü unter der Zeit (LLH-2311)',
    (hoehe) => {
      // Untereinander in der gedeckelten Spalte machten Statuswahl und ⋮ die Zeile am Handy
      // 185 px hoch (Informationstelefon, e2e leisten-flaeche.spec.ts).
      const { container } = renderMitProviders(
        <ConfigProvider theme={{ token: { controlHeight: hoehe } }}>
          {zeile({ aktionen: <button type="button">Rückruf offen</button> })}
        </ConfigProvider>,
      );
      const spalte = container.querySelector('[data-lfh="metaspalte"]')!;
      const menue = screen.getByRole('button', { name: 'Aktionen zu Eintrag 409' });
      expect(spalte).toContainElement(screen.getByRole('button', { name: 'Rückruf offen' }));
      expect(spalte).not.toContainElement(menue);
      expect(kopfzeile()).not.toContainElement(menue);
      expect(screen.getByText('14:06').parentElement).toContainElement(menue);
    },
  );

  describe('am Handy (nj8658vv)', () => {
    const aktion = <button type="button">Als gesehen markieren</button>;

    it.each([
      ['hochkant', 390, 844],
      ['quer', 844, 390],
    ])('%s: Aktionen und Menü stehen unter dem Text, nicht in der Metaspalte', (_, b, h) => {
      setzeViewportBreite(b);
      setzeViewportHoehe(h);
      const { container } = renderMitProviders(
        <ConfigProvider theme={{ token: { controlHeight: 48 } }}>
          {zeile({ aktionen: aktion })}
        </ConfigProvider>,
      );
      const reihe = container.querySelector('[data-lfh="aktionen-unter-text"]')!;
      expect(reihe).toContainElement(screen.getByRole('button', { name: 'Als gesehen markieren' }));
      expect(reihe).toContainElement(
        screen.getByRole('button', { name: 'Aktionen zu Eintrag 409' }),
      );
      const spalte = container.querySelector('[data-lfh="metaspalte"]')!;
      expect(spalte).toContainElement(screen.getByText(VERFASSER));
      expect(spalte).toContainElement(screen.getByText('Funk'));
      expect(spalte).not.toContainElement(
        screen.getByRole('button', { name: 'Als gesehen markieren' }),
      );
    });

    it('ohne Verfasser und Weg bleibt keine leere Metaspalte', () => {
      setzeViewportBreite(390);
      const { container } = renderMitProviders(
        <Zeitachseneintrag zeit="14:06" typwort="Meldung" aktionen={aktion}>
          Pegel steigt.
        </Zeitachseneintrag>,
      );
      expect(container.querySelector('[data-lfh="aktionen-unter-text"]')).not.toBeNull();
      expect(container.querySelector('[data-lfh="metaspalte"]')).toBeNull();
    });

    it('ohne Metaspalte steht eine kurze Aktion neben dem Text, eine lange rutscht darunter', () => {
      setzeViewportBreite(390);
      const { container } = renderMitProviders(
        <Zeitachseneintrag zeit="14:06" typwort="Ausgabe" aktionen={aktion}>
          Pegel steigt.
        </Zeitachseneintrag>,
      );
      // Der Text beansprucht 14em; passt die Aktion daneben nicht, bricht sie um, nie der Text zusammen.
      const text = container.querySelector<HTMLElement>('[data-lfh="eintrag-text"]')!;
      expect(text.style.flex).toBe('1 1 14em');
      // Ein kurzer Text beansprucht nur seine eigene Breite.
      expect(text.style.maxWidth).toBe('max-content');
      const reihe = container.querySelector<HTMLElement>('[data-lfh="aktionen-unter-text"]')!;
      expect(reihe.style.flex).toBe('0 0 auto');
      expect(reihe.style.maxWidth).toBe('100%');
    });

    it('neben Verfasser und Weg bliebe dem Text zu wenig: Die Aktion steht darunter', () => {
      setzeViewportBreite(390);
      const { container } = renderMitProviders(
        <ConfigProvider theme={{ token: { controlHeight: 48 } }}>
          {zeile({ aktionen: aktion })}
        </ConfigProvider>,
      );
      const reihe = container.querySelector<HTMLElement>('[data-lfh="aktionen-unter-text"]')!;
      expect(reihe.style.flex).toBe('0 0 100%');
    });

    it('ab 768 × 500 px bleiben die Aktionen rechts', () => {
      setzeViewportBreite(768);
      setzeViewportHoehe(500);
      const { container } = renderMitProviders(zeile({ aktionen: aktion }));
      expect(container.querySelector('[data-lfh="aktionen-unter-text"]')).toBeNull();
      expect(container.querySelector('[data-lfh="metaspalte"]')).toContainElement(
        screen.getByRole('button', { name: 'Als gesehen markieren' }),
      );
    });
  });
});

function hexZuRgb(hex: string): string {
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}
