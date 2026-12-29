import { ConfigProvider } from 'antd';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { BisherigContext } from '../../einsatz/neuerRahmen';
import { BreiterRahmen, HandyRahmen } from '../../test/HandyRahmen';
import { stilBisher, stilNeu } from '../../test/randkante';
import { renderMitProviders } from '../../test/utils';
import KommKarte from '../../kommunikation/KommKarte';
import { antdToken, farbenHell } from '../../theme/tokens';
import Datenraster, { Datenfeld } from './Datenraster';
import { Kennzahl, Kennzahlenband } from './Kennzahl';
import { Kette, KopfKette, ohneMittelpunkt, WortMitZahl } from './kette';
import { Status } from './Status';
import MetaZeile from './MetaZeile';
import Paneel from './Paneel';

/** Die ruhige Gestalt des neuen Rahmens (`lebenslinie/AGENTS.md`, „Ruhige Gestalt“). */
const zeichne = (ui: ReactNode) =>
  renderMitProviders(
    <ConfigProvider theme={{ token: antdToken(farbenHell, 'kompakt') }}>{ui}</ConfigProvider>,
  ).container;
const amRechner = (ui: ReactNode) => zeichne(<BreiterRahmen>{ui}</BreiterRahmen>);
const amHandy = (ui: ReactNode) => zeichne(<HandyRahmen>{ui}</HandyRahmen>);
const lfh = (container: HTMLElement, name: string) => [
  ...container.querySelectorAll<HTMLElement>(`[data-lfh="${name}"]`),
];

const BAND = (
  <Kennzahlenband beschriftung="Meldungen in Zahlen">
    <Kennzahl
      titel="Unbearbeitet"
      wort="unbearbeitet"
      wert={13}
      groesse="klein"
      notiz="noch nicht gesichtet"
      ton="achtung"
      ziel="/meldungen"
    />
    <Kennzahl
      titel="Bestätigung überfällig"
      wert={2}
      groesse="gross"
      ton="alarm"
      notiz="3 h · Frist verstrichen"
    />
  </Kennzahlenband>
);

describe('Kennzahlenband am Rechner im neuen Rahmen', () => {
  it('liest sich als „Zahl Wort“ in Lesegröße, die Zahl nur wenig größer', () => {
    const [erste, zweite] = lfh(amRechner(BAND), 'kennzahl');
    expect(erste).toHaveTextContent(/^13 unbearbeitet noch nicht gesichtet$/);
    expect(zweite).toHaveTextContent(/^2 Bestätigung überfällig 3 h, Frist verstrichen$/);
    for (const zelle of [erste!, zweite!]) {
      const zahl = lfh(zelle, 'kennzahl-wert')[0]!;
      const wort = lfh(zelle, 'kennzahl-wort')[0]!;
      expect(parseFloat(zahl.style.fontSize)).toBeLessThanOrEqual(16);
      expect(parseFloat(wort.style.fontSize)).toBe(14);
    }
  });

  it('steht ohne Kästen: kein Fugenraster, kein Rahmen', () => {
    const [band] = lfh(amRechner(BAND), 'kennzahlenband');
    expect(band).not.toHaveAttribute('data-fugenraster');
    expect(band!.style.border).toBe('');
    expect(band).toHaveAttribute('role', 'group');
  });

  it('das Ziel bleibt ein erkennbares Ziel, der Alarm behält Zeichen und Fläche', () => {
    const [erste, zweite] = lfh(amRechner(BAND), 'kennzahl');
    expect(erste!.tagName).toBe('A');
    expect(parseFloat(erste!.style.minHeight)).toBeGreaterThanOrEqual(24);
    expect(lfh(erste!, 'kennzahl-wort')[0]).toHaveStyle({ textDecoration: 'underline' });
    expect(zweite).toHaveAttribute('data-drang', 'alarm');
    expect(lfh(zweite!, 'kennzahl-wert')[0]).toHaveAttribute('data-statt-kante', 'alarm');
  });

  it('lädt und scheitert wie bisher', () => {
    const container = amRechner(
      <Kennzahlenband>
        <Kennzahl titel="Frei" wert={null} zustand="laden" />
        <Kennzahl titel="Voll" wert={3} zustand="fehler" ton="alarm" />
      </Kennzahlenband>,
    );
    const [laden, fehler] = lfh(container, 'kennzahl');
    expect(laden).toHaveTextContent('···· Frei wird abgerufen');
    expect(laden).toHaveAttribute('aria-busy', 'true');
    expect(fehler).toHaveTextContent('? Voll Stand unbekannt');
    expect(fehler).not.toHaveAttribute('data-drang');
  });

  it('als Inhalt steht das Wort vor der Zahl, am Handy untereinander', () => {
    const band = (
      <Kennzahlenband alsInhalt>
        <Kennzahl titel="Temperatur" wert="18,4" einheit="°C" notiz="ergänzt" />
      </Kennzahlenband>
    );
    expect(lfh(amRechner(band), 'kennzahl')[0]).toHaveTextContent('Temperatur 18,4 °C ergänzt');
    const amGeraet = amHandy(band);
    expect(lfh(amGeraet, 'kennzahl')[0]).toHaveTextContent('Temperatur 18,4 °C ergänzt');
    expect(lfh(amGeraet, 'kennzahlenband')[0]).toHaveClass('lfh-angabenliste');
  });

  it('im bisherigen Rahmen und auf Papier bleibt das Band, wie es war', () => {
    const alt = lfh(zeichne(BAND), 'kennzahlenband')[0]!.outerHTML;
    expect(alt).toContain('data-fugenraster');
    const papier = amRechner(<BisherigContext value>{BAND}</BisherigContext>);
    expect(lfh(papier, 'kennzahlenband')[0]!.outerHTML).toBe(alt);
  });
});

describe('Angaben ohne Mittelpunkt', () => {
  const meta = (
    <MetaZeile>
      <MetaZeile.Teil>Fahrzeughalle</MetaZeile.Teil>
      <MetaZeile.Teil mono>14:32</MetaZeile.Teil>
    </MetaZeile>
  );

  it('MetaZeile trennt mit Abstand und liest sich getrennt', () => {
    expect(amRechner(meta).textContent).toBe('Fahrzeughalle 14:32');
    expect(zeichne(meta).textContent).toBe('Fahrzeughalle · 14:32');
  });

  it('das Meta am Paneelkopf trennt mit Komma', () => {
    const paneel = (
      <Paneel titel="Kräfte" meta="4 Abschnitte · 31 Einheiten">
        x
      </Paneel>
    );
    expect(lfh(amRechner(paneel), 'paneel-meta')[0]).toHaveTextContent(
      '4 Abschnitte, 31 Einheiten',
    );
    expect(lfh(zeichne(paneel), 'paneel-meta')[0]).toHaveTextContent('4 Abschnitte · 31 Einheiten');
  });

  it('ersetzt nur Text zwischen den Angaben, nicht die Angaben selbst', () => {
    expect(ohneMittelpunkt('seit 0800 · 2 Bezirke')).toBe('seit 0800, 2 Bezirke');
    expect(ohneMittelpunkt('····')).toBe('····');
    expect(ohneMittelpunkt(7)).toBe(7);
    const knoten = amRechner(
      <p>
        {ohneMittelpunkt(
          <>
            <b>Kräfte 26</b>
            {' · '}
            <i>Betreute 55</i> · davon 14
          </>,
        )}
      </p>,
    );
    expect(knoten.textContent).toBe('Kräfte 26, Betreute 55, davon 14');
    expect(knoten.querySelector('b')).not.toBeNull();
  });
});

describe('Kein Kasten im Kasten', () => {
  it('Raster und Paneel nehmen Rahmen und Fuge aus Schaltern, der bisherige Rahmen behält sie', () => {
    const container = zeichne(
      <Paneel titel="Raumdaten">
        <Datenraster>
          <Datenfeld label="Status">aktiv</Datenfeld>
        </Datenraster>
      </Paneel>,
    );
    const raster = lfh(container, 'datenraster')[0]!;
    expect(stilBisher(raster, 'border')).toMatch(/^1px solid/);
    expect(raster.style.border).toContain('--lfh-innen-rahmen');
    expect(lfh(container, 'paneel')[0]!.style.border).toContain('--lfh-innen-rahmen');
    expect(stilNeu(lfh(container, 'datenfeld')[0]!, 'background')).toBeDefined();
  });
});

describe('Ketten, die eine Seite selbst zusammensetzt', () => {
  const zeilen = (
    <>
      <p>
        <Kette>
          <b>20 EP</b> · Feldküche{null}
        </Kette>
      </p>
      <p>
        <KopfKette>Einheiten · 2 ohne Ausgabe · 1 mit Ausgabe</KopfKette>
      </p>
      <p>
        <WortMitZahl wort="Mit Ausgabe" zahl={3} />
      </p>
      <p>
        <Status ton="achtung" wort="mittel · unbestätigt" />
      </p>
    </>
  );
  const texte = (c: HTMLElement) => [...c.querySelectorAll('p')].map((p) => p.textContent?.trim());

  it('nehmen im neuen Rahmen Komma, Doppelpunkt und Klammer', () => {
    expect(texte(amRechner(zeilen))).toEqual([
      '20 EP, Feldküche',
      'Einheiten: 2 ohne Ausgabe, 1 mit Ausgabe',
      'Mit Ausgabe (3)',
      'mittel, unbestätigt',
    ]);
  });

  it('bleiben im bisherigen Rahmen, wie sie waren', () => {
    expect(texte(zeichne(zeilen))).toEqual([
      '20 EP · Feldküche',
      'Einheiten · 2 ohne Ausgabe · 1 mit Ausgabe',
      'Mit Ausgabe · 3',
      'mittel · unbestätigt',
    ]);
  });
});

describe('Karte mit Zeitspalte', () => {
  const karte = (
    <KommKarte zeit="1924" nr="#14">
      Wasser im Keller
    </KommKarte>
  );
  const teile = (c: HTMLElement) => ({
    karte: lfh(c, 'komm-karte')[0]!,
    zeit: lfh(c, 'komm-karte-zeit')[0]!,
  });

  it('steht am Handy über dem Inhalt, am Rechner daneben, beide ohne Spaltenlinie', () => {
    const handy = teile(amHandy(karte));
    expect(handy.karte).toHaveStyle({ flexDirection: 'column' });
    expect(handy.zeit.style.borderInlineEnd).toBe('');
    const rechner = teile(amRechner(karte));
    expect(rechner.karte.style.flexDirection).toBe('');
    expect(rechner.zeit.style.borderInlineEnd).toBe('');
  });

  it('behält im bisherigen Rahmen Spalte und Linie', () => {
    const { karte: k, zeit } = teile(zeichne(karte));
    expect(k.style.flexDirection).toBe('');
    expect(zeit.style.borderInlineEnd).toMatch(/^1px solid/);
  });
});
