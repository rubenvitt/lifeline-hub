/**
 * Die Dichte-Staffel als Träger (A1 Festlegung 4): die drei Stufen erzeugen unterschiedliche
 * Tokens. Geprüft werden auch die Abstände: ein `antdToken`, das `padding*` weiter aus der
 * Modulkonstante läse, wäre sonst halb verdrahtet und trotzdem grün. Dazu das seitliche
 * Steuerelement-Polster (`controlPaddingHorizontal*`), das ebenfalls der Stufe folgt.
 */
import { theme as antdTheme, type CheckboxProps, type RadioProps } from 'antd';
import { describe, expect, it } from 'vitest';
import { antdToken, dichten, farbenHell, flaeche, type Dichte } from './tokens';
import { seitenrinne } from './tokens';
import { navDrawerBreite, navDrawerRand } from './tokens';
import {
  antdAlgorithmus,
  antdHinweis,
  antdKaestchen,
  antdKlappkopf,
  antdKomponenten,
  antdOptionsknopf,
  kopfzeilenMasse,
  switchMasse,
} from './tokens';
import { farbenDunkel } from './tokens';
import { kontrast } from '../test/farbmass';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `ThemeConfig['token']` ist optional getypt — hier nicht wegcasten, sondern
 *  laut scheitern, wenn `antdToken` nichts liefert. */
function tokenFuer(dichte: Dichte) {
  const t = antdToken(farbenHell, dichte);
  if (!t) throw new Error(`antdToken lieferte keine Tokens für ${dichte}`);
  return t;
}

describe('Dichte-Staffel (A1 Festlegung 4)', () => {
  it('trägt die drei in A1 festgelegten Steuerhöhen', () => {
    expect(dichten.kompakt.zeilenhoehe).toBe(30);
    expect(dichten.komfortabel.zeilenhoehe).toBe(48);
    expect(dichten.handschuh.zeilenhoehe).toBe(72);
  });

  it('lässt die Grundschrift nur einmal steigen — Handschuh ändert die Hand, nicht das Auge', () => {
    expect(dichten.kompakt.schriftgroesse).toBe(13.5);
    expect(dichten.komfortabel.schriftgroesse).toBe(15);
    expect(dichten.handschuh.schriftgroesse).toBe(15);
  });

  // Literale statt Rechnung: das Raster ist eine Festlegung (Change `m113c8ln-abstandsraster`,
  // design.md D1), keine Ableitung.
  it('staffelt das Abstandsraster auf Vielfachen von 4 mit (Spec `abstandsraster`)', () => {
    expect(dichten.kompakt.abstand).toEqual({ xxs: 4, xs: 4, sm: 8, md: 12, lg: 16, xl: 24 });
    expect(dichten.komfortabel.abstand).toEqual({ xxs: 4, xs: 4, sm: 12, md: 20, lg: 28, xl: 40 });
    expect(dichten.handschuh.abstand).toEqual({ xxs: 4, xs: 8, sm: 16, md: 24, lg: 44, xl: 64 });
  });

  it('hält das Raster je Stufe auf Vielfachen von 4, nicht fallend und nie unter kompakt', () => {
    const stufen = ['xxs', 'xs', 'sm', 'md', 'lg', 'xl'] as const;
    for (const dichte of ['kompakt', 'komfortabel', 'handschuh'] as const) {
      const raster = dichten[dichte].abstand;
      stufen.forEach((stufe, i) => {
        expect(raster[stufe] % 4, `${dichte}.${stufe}`).toBe(0);
        if (i > 0)
          expect(raster[stufe], `${dichte}.${stufe}`).toBeGreaterThanOrEqual(raster[stufen[i - 1]]);
        expect(raster[stufe], `${dichte}.${stufe}`).toBeGreaterThanOrEqual(
          dichten.kompakt.abstand[stufe],
        );
      });
    }
    // Untergrenze aus `einsatztauglichkeit-layout` (Abstand zwischen Bedienzielen im Handschuh).
    expect(dichten.handschuh.abstand.sm).toBeGreaterThanOrEqual(16);
  });

  // Literale statt `dichten.x.kleineZeilenhoehe`, sonst prüfte der Test die Konstante gegen sich
  // selbst.
  it('setzt die kleine Steuerhöhe je Stufe auf den A1-Gate-3-Boden (LFH-361 · B5a)', () => {
    expect(dichten.kompakt.kleineZeilenhoehe).toBe(24);
    expect(dichten.komfortabel.kleineZeilenhoehe).toBe(48);
    expect(dichten.handschuh.kleineZeilenhoehe).toBe(72);
  });

  it('setzt controlHeight und fontSize aus der gewählten Stufe', () => {
    expect(tokenFuer('handschuh').controlHeight).toBe(72);
    expect(tokenFuer('komfortabel').fontSize).toBe(15);
  });

  /**
   * Ohne diesen Token leitet antd `controlHeightSM` mit Faktor 0,75 ab (komfortabel 36 px statt
   * des Gate-3-Bodens 48). Der zweite `expect` je Stufe schließt aus, dass zufällig derselbe Wert
   * steht, den antd ohnehin gerechnet hätte.
   */
  it('reicht die kleine Steuerhöhe durch, statt sie antd ableiten zu lassen', () => {
    for (const stufe of ['kompakt', 'komfortabel', 'handschuh'] as const) {
      const t = tokenFuer(stufe);
      expect(t.controlHeightSM).toBe(dichten[stufe].kleineZeilenhoehe);
      expect(t.controlHeightSM).not.toBe(dichten[stufe].zeilenhoehe * 0.75);
    }
  });

  it('führt die Stufe bis in die Abstände durch, nicht nur bis zur Steuerhöhe', () => {
    const t = tokenFuer('handschuh');
    expect(t.padding).toBe(dichten.handschuh.abstand.md);
    expect(t.paddingSM).toBe(dichten.handschuh.abstand.sm);
    expect(t.paddingXS).toBe(dichten.handschuh.abstand.xs);
    expect(t.paddingLG).toBe(dichten.handschuh.abstand.lg);
    expect(t.margin).toBe(dichten.handschuh.abstand.md);
    expect(t.marginSM).toBe(dichten.handschuh.abstand.sm);
    expect(t.marginXS).toBe(dichten.handschuh.abstand.xs);
    expect(t.marginLG).toBe(dichten.handschuh.abstand.lg);
  });

  /**
   * Kein Abstandstoken bleibt auf antds fester Vorgabe (XXS 4, MD 20, XL 32): jedes kommt aus dem
   * Raster der Stufe (design.md D2). MD fällt mit LG zusammen, weil das Raster dazwischen keine
   * Stufe hat.
   */
  it('bildet auch XXS, MD und XL auf das Raster ab', () => {
    for (const dichte of ['kompakt', 'komfortabel', 'handschuh'] as const) {
      const t = tokenFuer(dichte);
      const r = dichten[dichte].abstand;
      expect([t.paddingXXS, t.marginXXS], dichte).toEqual([r.xxs, r.xxs]);
      expect([t.paddingMD, t.marginMD], dichte).toEqual([r.lg, r.lg]);
      expect([t.paddingXL, t.marginXL], dichte).toEqual([r.xl, r.xl]);
    }
    const kompakt = tokenFuer('kompakt');
    const handschuh = tokenFuer('handschuh');
    expect(handschuh.paddingMD).toBeGreaterThan(kompakt.paddingMD as number);
    expect(handschuh.marginXL).toBeGreaterThan(kompakt.marginXL as number);
  });

  /**
   * Das seitliche Steuerelement-Polster (Select-Option, Dropdown-Eintrag, Input SM/LG) folgt dem
   * Raster: normal auf `md`, klein auf `sm` (Change `tfabqe09-control-polster-dichte`, D1). In
   * `kompakt` sind das antds Vorgaben 12 und 8, dort ändert sich kein Pixel. Die Inhaltspolster
   * `paddingContent*` (Knopf, Modal, Alert, Liste) bleiben bewusst bei antd (D2).
   */
  it('lässt das Steuerelement-Polster mit der Dichte wachsen, die Inhaltspolster nicht', () => {
    for (const dichte of ['kompakt', 'komfortabel', 'handschuh'] as const) {
      const t = tokenFuer(dichte);
      const r = dichten[dichte].abstand;
      expect(t.controlPaddingHorizontal, dichte).toBe(r.md);
      expect(t.controlPaddingHorizontalSM, dichte).toBe(r.sm);
      expect(
        Object.keys(t).filter((k) => k.startsWith('paddingContent')),
        dichte,
      ).toEqual([]);
    }
    const kompakt = tokenFuer('kompakt');
    expect([kompakt.controlPaddingHorizontal, kompakt.controlPaddingHorizontalSM]).toEqual([12, 8]);
    const handschuh = tokenFuer('handschuh');
    expect([handschuh.controlPaddingHorizontal, handschuh.controlPaddingHorizontalSM]).toEqual([
      24, 16,
    ]);
  });

  it('erzeugt für jede Stufe einen anderen Token-Satz (Spec §2.1)', () => {
    const saetze = (['kompakt', 'komfortabel', 'handschuh'] as const).map((d) =>
      JSON.stringify(antdToken(farbenHell, d)),
    );
    expect(new Set(saetze).size).toBe(3);
  });

  it('bleibt ohne Dichte-Argument auf der kompakten Stufe (A0-Verhalten unverändert)', () => {
    expect(antdToken(farbenHell)).toEqual(antdToken(farbenHell, 'kompakt'));
  });
});

describe('Flächenmaße als Token', () => {
  it('exportiert Flächenmaße als Token statt als verstreute Pixel', () => {
    expect(flaeche.seiteSchmal).toBeGreaterThan(0);
    expect(flaeche.zustandOben).toBeGreaterThan(0);
  });

  it('trägt die gemessenen Baselines aus der Spec §2.2 (ohne die entfallene Listenbreite)', () => {
    expect(flaeche).toEqual({
      seiteSchmal: 900,
      zustandOben: 80,
      kachelMin: 260,
      kachelMinKlein: 220,
    });
  });
});

/**
 * Die Seitenrinne ist die VIEWPORT-Achse, deshalb ein eigener Export statt Schlüsseln in
 * `flaeche` (dessen `toEqual`-Pin oben ist erschöpfend). Die CSS-Seite bewacht
 * `rollen.guard.test.ts`.
 */
describe('Seitenrinne (LFH-329 · B1)', () => {
  it('exportiert die Seitenrinne als Viewport-Paar (LFH-329 · B1)', () => {
    expect(seitenrinne).toEqual({ breit: 24, schmal: 12 });
    // Benannte Diagnose gegen ein vertauschtes Paar.
    expect(seitenrinne.schmal).toBeLessThan(seitenrinne.breit);
  });
});

/**
 * Die Breite des Navigations-Drawers ist wie die Seitenrinne eine VIEWPORT-Aussage, deshalb
 * ein eigener Export statt eines Schlüssels in `flaeche`.
 */
describe('Navigations-Drawer (LFH-329 · B1/H11)', () => {
  it('exportiert die Breite des Navigations-Drawers als Token (LFH-329 · B1)', () => {
    // LLH-1734: 360 px, höchstens die Fensterbreite minus 48 px (bei 390 px also 342 statt 280).
    expect(navDrawerBreite).toBe(360);
    expect(navDrawerRand).toBe(48);
  });

  it('lässt den geschlossenen Flächen-Pin unberührt', () => {
    // Der Drawer bekommt bewusst KEINEN Platz in `flaeche`.
    expect(Object.keys(flaeche)).toHaveLength(4);
    expect(flaeche).not.toHaveProperty('navDrawer');
  });
});

/**
 * Der Kippschalter folgt der Staffel (LFH-380): antd rechnet seine Höhe aus der Schrift, nicht
 * aus `controlHeight`. Die Böden stehen als LITERALE da. Kein Render (jsdom rechnet kein
 * Layout); ob antd die Namen honoriert, belegt `ThemeModeProvider.test.tsx`.
 */
describe('Switch-Maße (LFH-380)', () => {
  const STUFEN: Dichte[] = ['kompakt', 'komfortabel', 'handschuh'];

  it('hebt den Schalter je Stufe auf den Gate-3-Boden: 24×48 · 48×96 · 72×144', () => {
    const kasten = (d: Dichte) => {
      const m = switchMasse(dichten[d]);
      return { hoehe: m.trackHeight, breite: m.trackMinWidth };
    };
    expect(kasten('kompakt')).toEqual({ hoehe: 24, breite: 48 });
    expect(kasten('komfortabel')).toEqual({ hoehe: 48, breite: 96 });
    expect(kasten('handschuh')).toEqual({ hoehe: 72, breite: 144 });
  });

  it('zieht den abhängigen Satz mit — der Griff füllt die Spur in jeder Stufe', () => {
    // antd leitet Griff, Mindestbreite und Innenränder aus der SCHRIFT ab und rechnet sie bei einem
    // überschriebenen Token nicht nach; nur `trackHeight` ergäbe einen 18-px-Griff in 72-px-Spur.
    for (const d of STUFEN) {
      const m = switchMasse(dichten[d]);
      expect(m.handleSize + 2 * m.trackPadding, d).toBe(m.trackHeight);
      expect(m.trackMinWidth, d).toBe(2 * m.handleSize + 4 * m.trackPadding);
      expect(m.innerMinMargin, d).toBe(m.handleSize / 2);
      expect(m.innerMaxMargin, d).toBe(m.handleSize + 3 * m.trackPadding);
    }
  });

  it('lässt den Innenabstand der Spur bei antds festen 2 px', () => {
    for (const d of STUFEN) expect(switchMasse(dichten[d]).trackPadding, d).toBe(2);
  });

  it('antdKomponenten trägt die Maße der GEWÄHLTEN Stufe, nicht die kompakte', () => {
    // Die Rechnung muss auch an der globalen Stelle hängen; ein vergessener Dichte-Parameter ließe
    // den Schalter still auf kompakt stehen.
    expect(antdKomponenten(farbenHell, 'kompakt').Switch).toMatchObject({ trackHeight: 24 });
    expect(antdKomponenten(farbenHell, 'komfortabel').Switch).toMatchObject({ trackHeight: 48 });
    expect(antdKomponenten(farbenHell, 'handschuh').Switch).toMatchObject({ trackHeight: 72 });
  });
});

/**
 * Tab (LFH-724): antd rechnet ihn aus der SCHRIFT, `2 × paddingSM + (fontSize + 8)` — gemessen
 * 35,5 / 45 / 55 px, also unter der Staffel in `komfortabel` und `handschuh`. Den Collapse-Kopf
 * trägt `antdKlappkopf` (LFH-653). Die Böden stehen als LITERALE da; die gerenderte Höhe misst
 * `e2e/trefflaeche-pruefflaechen.spec.ts`.
 */
describe('Tab-Kopfzeile (LFH-724)', () => {
  const STUFEN: Dichte[] = ['kompakt', 'komfortabel', 'handschuh'];
  const BODEN: Record<Dichte, number> = { kompakt: 30, komfortabel: 48, handschuh: 72 };
  /** antds Zeilenhöhe der Grundschrift: `fontSize + 8` (`getLineHeight`). */
  const zeile = (d: Dichte) => dichten[d].schriftgroesse + 8;

  it('hebt die Kopfzeile je Stufe mindestens auf die Steuerhöhe 30 / 48 / 72', () => {
    for (const d of STUFEN) {
      const { polsterVertikal } = kopfzeilenMasse(dichten[d]);
      expect(2 * polsterVertikal + zeile(d), d).toBeGreaterThanOrEqual(BODEN[d]);
    }
  });

  it('lässt kompakt bei antds Vorgabe paddingSM — nur, wo die Zeile zu niedrig wäre, wächst sie', () => {
    expect(kopfzeilenMasse(dichten.kompakt).polsterVertikal).toBe(dichten.kompakt.abstand.sm);
    // Und kein Aufblähen über den Boden hinaus: in handschuh genau 72.
    expect(2 * kopfzeilenMasse(dichten.handschuh).polsterVertikal + zeile('handschuh')).toBe(72);
  });

  it('antdKomponenten trägt das Polster der GEWÄHLTEN Stufe am Tab, den Collapse-Kopf nicht', () => {
    const pv = kopfzeilenMasse(dichten.handschuh).polsterVertikal;
    expect(antdKomponenten(farbenHell, 'handschuh').Tabs).toMatchObject({
      horizontalItemPadding: `${pv}px 0`,
    });
    expect(antdKomponenten(farbenHell, 'kompakt').Tabs).toMatchObject({
      horizontalItemPadding: `${dichten.kompakt.abstand.sm}px 0`,
    });
    // Eine Regel, ein Träger: der Collapse-Kopf hängt am Kontext (`antdKlappkopf`).
    expect(antdKomponenten(farbenHell, 'handschuh').Collapse).toBeUndefined();
  });
});

/**
 * Der gewählte Radio-Knopf (Knopfform) schreibt seinen TEXT in antds `colorPrimary`, am Tag bis
 * LFH-661 6,59 : 1 und damit unter dem Tagesboden 7 : 1. Blauer Bedien-TEXT nimmt `bedienText`.
 *
 * Die Regel sitzt im global geladenen `index.css` und trifft NUR den Text. Ein Token
 * `Radio.colorPrimary` färbte auch Scheibe, `solid`-Fläche und Hover-Fläche.
 */
describe('Radio-Knopf: Text in bedienText (LFH-677)', () => {
  // `index.css` lädt global (`main.tsx`); `sprache.css` nur mit den Bausteinen, die es importieren.
  const css = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'index.css'),
    'utf8',
  );

  it('der gewählte Knopf und der Knopf unter dem Zeiger lesen --lfh-bedien-text', () => {
    const regel = /([^{}]*)\{\s*color:\s*var\(--lfh-bedien-text\);\s*\}/.exec(css);
    expect(regel, 'Regel mit color: var(--lfh-bedien-text)').not.toBeNull();
    const selektoren = regel![1];
    expect(selektoren).toContain('.ant-radio-button-wrapper-checked');
    // Nur der Stil `outline`: im Stil `solid` stünde `bedienText` auf satter `bedien`-Fläche.
    expect(selektoren).toContain('.ant-radio-group-outline ');
    expect(selektoren).not.toMatch(/\.ant-radio-group[\s:]/);
    expect(selektoren).toContain(':hover');
    // Gesperrte Knöpfe behalten antds Sperrfarbe.
    expect(selektoren).toContain(':not(.ant-radio-button-wrapper-disabled)');
  });

  it('kein Komponenten-Token für das Radio — der färbte auch Scheibe und Flächen', () => {
    expect(antdKomponenten(farbenHell, 'kompakt').Radio).toBeUndefined();
    expect(antdKomponenten(farbenDunkel, 'kompakt').Radio).toBeUndefined();
  });
});

/**
 * Klappkopf von antds `Collapse` (LFH-653). antd rechnet den Kopf aus Schrift und `paddingSM`
 * (gemessen 36 / 45 / 55 px), nicht aus `controlHeight`. Der Boden kommt über den Kontext; die
 * Literale sind die Staffel, nicht ihre Quelle.
 */
describe('Klappkopf folgt der Staffel (LFH-653)', () => {
  const SOLL: Record<Dichte, number> = { kompakt: 30, komfortabel: 48, handschuh: 72 };

  it('setzt den Boden der GEWÄHLTEN Stufe und stellt die Beschriftung mittig', () => {
    for (const d of Object.keys(SOLL) as Dichte[]) {
      const kopf = antdKlappkopf(d).styles;
      expect(typeof kopf, d).toBe('object');
      expect((kopf as { header?: unknown }).header, d).toEqual({
        minHeight: SOLL[d],
        alignItems: 'center',
      });
    }
  });
});

/**
 * Schließen-Kreuz eines Hinweises (LLH-1798, Spec `einsatztauglichkeit-layout`): antd zeichnet es in
 * jeder Stufe 12 × 14 px groß. Unbeschriftetes Ziel, also die kleine Steuerhöhe auf BEIDEN Achsen,
 * 24 / 48 / 72. Höhenneutral: der negative Rand nimmt den Zuwachs über die Kreuzgröße (`1em`, antd
 * setzt Schrift und Zeilenhöhe des Knopfs auf `fontSizeIcon`) aus dem Layout. Literale, nicht die
 * Quelle.
 */
describe('Schließen-Kreuz eines Hinweises folgt der Staffel (LLH-1798)', () => {
  const SOLL: Record<Dichte, number> = { kompakt: 24, komfortabel: 48, handschuh: 72 };

  it('setzt den Boden der GEWÄHLTEN Stufe auf beiden Achsen, mittig und höhenneutral', () => {
    for (const d of Object.keys(SOLL) as Dichte[]) {
      const stile = antdHinweis(d).styles;
      expect(typeof stile, d).toBe('object');
      expect((stile as { close?: unknown }).close, d).toEqual({
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: SOLL[d],
        minHeight: SOLL[d],
        marginBlock: `calc((1em - ${SOLL[d]}px) / 2)`,
      });
    }
  });
});

/**
 * Beschriftetes Kästchen (LFH-907): antds `label.ant-checkbox-wrapper` ist nur so hoch wie seine
 * Schrift (gemessen 21,5 / 36 px) und hat dafür kein Komponenten-Token. Der Boden ist die kurze
 * Achse aus Gate 3, 24 / 48 / 72 — in `kompakt` die kleine Steuerhöhe, nicht 30: das Kästchen
 * steht oft in einer Textzeile und bliebe dort optisch, wie es war. Literale, nicht die Quelle.
 */
describe('Beschriftetes Kästchen folgt der Staffel (LFH-907)', () => {
  const SOLL: Record<Dichte, number> = { kompakt: 24, komfortabel: 48, handschuh: 72 };

  /** antd ruft die Stilfunktion mit den Props des Kästchens. */
  function stileFuer(d: Dichte, props: CheckboxProps) {
    const stile = antdKaestchen(d).styles;
    expect(typeof stile, d).toBe('function');
    return (stile as (info: { props: CheckboxProps }) => { root?: unknown })({ props });
  }

  it('setzt den Boden der GEWÄHLTEN Stufe am Label und stellt Box und Text mittig', () => {
    for (const d of Object.keys(SOLL) as Dichte[]) {
      expect(stileFuer(d, { children: 'Werte behalten' }).root, d).toEqual({
        minHeight: SOLL[d],
        alignItems: 'center',
      });
    }
  });

  it('lässt das Kästchen OHNE Text frei — im Tabellenfilter trägt der Menüeintrag die Höhe', () => {
    expect(stileFuer('handschuh', {}).root).toBeUndefined();
  });

  it('kein Komponenten-Token für das Kästchen — antd kennt keins für die Höhe des Labels', () => {
    expect(antdKomponenten(farbenHell, 'handschuh').Checkbox).toBeUndefined();
  });
});

/**
 * Beschrifteter Optionsknopf (LFH-1048): `label.ant-radio-wrapper` ist gebaut wie das Label des
 * Kästchens (ohne Boden gemessen 21,5 / 23 / 23 px). Derselbe Boden 24 / 48 / 72. `Radio.Button` läuft
 * durch dieselbe Stilfunktion; dort bleibt der Boden wirkungslos, solange er die Knopfhöhe nicht
 * übersteigt. Literale, nicht die Quelle.
 */
describe('Beschrifteter Optionsknopf folgt der Staffel (LFH-1048)', () => {
  const SOLL: Record<Dichte, number> = { kompakt: 24, komfortabel: 48, handschuh: 72 };

  /** antd ruft die Stilfunktion mit den Props des Optionsknopfs. */
  function stileFuer(d: Dichte, props: RadioProps) {
    const stile = antdOptionsknopf(d).styles;
    expect(typeof stile, d).toBe('function');
    return (stile as (info: { props: RadioProps }) => { root?: unknown })({ props });
  }

  it('setzt den Boden der GEWÄHLTEN Stufe am Label und stellt Kreis und Text mittig', () => {
    for (const d of Object.keys(SOLL) as Dichte[]) {
      expect(stileFuer(d, { children: 'Mitlöschen' }).root, d).toEqual({
        minHeight: SOLL[d],
        alignItems: 'center',
      });
    }
  });

  it('lässt den Optionsknopf OHNE Text frei — die Auswahlspalte einer Tabelle trägt die Höhe', () => {
    expect(stileFuer('handschuh', {}).root).toBeUndefined();
  });

  it('der Boden übersteigt nie die Höhe von Radio.Button (controlHeight und controlHeightSM)', () => {
    for (const d of Object.keys(SOLL) as Dichte[]) {
      const t = tokenFuer(d);
      expect(t.controlHeight, d).toBeGreaterThanOrEqual(SOLL[d]);
      expect(t.controlHeightSM, d).toBeGreaterThanOrEqual(SOLL[d]);
    }
  });

  it('kein Komponenten-Token für den Optionsknopf — antd kennt keins für die Höhe des Labels', () => {
    expect(antdKomponenten(farbenHell, 'handschuh').Radio).toBeUndefined();
  });
});

/**
 * Geerbter Text hält die Böden der Bedien-Leitlinie (LFH-652, Spec `textkontrast-rollen`).
 * Geprüft wird der von antd AUFGELÖSTE Token mit dem echten Algorithmus je Modus: `colorLink` ist
 * ein Seed, den die dunkle Palette umrechnet; ein bloßer Blick auf `antdToken()` sähe das nicht.
 */
describe('Geerbte Textfarben auf Textrollen (LFH-652)', () => {
  const modi = [
    ['Tag', farbenHell, false],
    ['Nacht', farbenDunkel, true],
  ] as const;

  for (const [name, farben, dunkel] of modi) {
    const aufgeloest = () =>
      antdTheme.getDesignToken({
        token: antdToken(farben),
        algorithm: antdAlgorithmus(dunkel),
      });

    it(`${name}: Link in Ruhe, unter dem Zeiger und gedrückt trägt bedienText`, () => {
      const t = aufgeloest();
      expect(t.colorLink).toBe(farben.bedienText);
      expect(t.colorLinkHover).toBe(farben.bedienText);
      expect(t.colorLinkActive).toBe(farben.bedienText);
    });

    it(`${name}: unter dem Zeiger unterstreicht der Link, statt den Ton zu wechseln`, () => {
      expect(aufgeloest().linkHoverDecoration).toBe('underline');
    });

    it(`${name}: Beschreibungstext auf gedaempft, Tertiär und Platzhalter bleiben schwach`, () => {
      const t = aufgeloest();
      expect(t.colorTextDescription).toBe(farben.gedaempft);
      expect(t.colorTextTertiary).toBe(farben.schwach);
      expect(t.colorTextPlaceholder).toBe(farben.schwach);
    });

    it(`${name}: Formularmeldung und Pflichtmarke in der Textrolle des Status`, () => {
      expect(antdKomponenten(farben, 'kompakt').Form).toEqual({
        colorError: farben.alarmText,
        colorWarning: farben.achtungText,
      });
    });

    it(`${name}: Standardknopf schreibt unter dem Zeiger und gedrückt bedienText, die Kante bleibt`, () => {
      const knopf = antdKomponenten(farben, 'kompakt').Button;
      expect(knopf).toMatchObject({
        defaultHoverColor: farben.bedienText,
        defaultActiveColor: farben.bedienText,
      });
      expect(knopf).not.toHaveProperty('defaultHoverBorderColor');
    });

    it(`${name}: Linkknopf zeigt den Zeiger als bedienFlaeche`, () => {
      expect(antdKomponenten(farben, 'kompakt').Button).toMatchObject({
        linkHoverBg: farben.bedienFlaeche,
      });
    });
  }

  it('globales colorError bleibt die Füllfarbe — Kante, Badge und Gefahrknopf lesen sie', () => {
    expect(antdToken(farbenHell)?.colorError).toBe(farbenHell.alarm);
    expect(antdToken(farbenDunkel)?.colorError).toBe(farbenDunkel.alarm);
  });
});

/**
 * Die Füße, die antd selbst baut (LFH-653): Modal-Fuß, `modal.confirm` und `Popconfirm` trennen
 * ihre Knöpfe mit `marginXS` (4 / 4 / 8 px). Eine globale Regel in `index.css` setzt den zweiten
 * Knopf auf antds `padding` (12 / 20 / 24), Rückfrage und Blase tragen sie seit LLH-2667 als
 * `gap` einer umbrechenden Reihe — die Variable löst am Fuß auf, wo eine
 * Komponenten-Überschreibung von `marginXS` nie ankam (D4 in
 * `openspec/changes/archive/2026-10-01-lfh-653-erfassung-handschuh-klappkopf-fuge/design.md`).
 * Quelltext statt Pixel: jsdom rechnet kein Layout, die Auflösung messen
 * `e2e/dokumente.spec.ts` und `e2e/dialogfuss-dichte.spec.ts`.
 */
describe('Fußfuge der antd-Füße (LFH-653)', () => {
  // Ohne Kommentare: sonst fiele der Kommentar über der Regel in die erste Selektorgruppe.
  const css = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'index.css'),
    'utf8',
  ).replace(/\/\*[\s\S]*?\*\//g, '');

  /** Selektoren der Regel, deren Rumpf genau `rumpf` ist (Leerraum egal). */
  const regelMit = (rumpf: RegExp) => {
    const regel = new RegExp(`([^{}]*)\\{\\s*${rumpf.source}\\s*\\}`).exec(css);
    return regel?.[1].split(',').map((s) => s.replace(/\s+/g, ' ').trim()) ?? null;
  };

  it('der Modal-Fuß trennt mit var(--ant-padding) am Folgeknopf', () => {
    // `:root` hebt die Regel über antds `:where(…)`-Selektoren (Modal: vier Klassen), egal in
    // welcher Reihenfolge cssinjs und `index.css` im Dokument stehen.
    expect(regelMit(/margin-inline-start:\s*var\(--ant-padding\);/)).toEqual([
      ':root .ant-modal .ant-modal-footer > .ant-btn + .ant-btn',
    ]);
  });

  // LLH-2667: Passen die Knöpfe nicht nebeneinander, brechen sie um. Eine Randfuge wirkt nur
  // waagerecht; `gap` hält dieselbe Fuge auch zwischen den Zeilen.
  it('Rückfrage und Blase sind umbrechende Reihen mit gap var(--ant-padding)', () => {
    expect(
      regelMit(
        /display:\s*flex;\s*flex-wrap:\s*wrap;\s*justify-content:\s*flex-end;\s*gap:\s*var\(--ant-padding\);/,
      ),
    ).toEqual([
      ':root .ant-modal-confirm .ant-modal-confirm-btns',
      ':root .ant-popconfirm .ant-popconfirm-buttons',
    ]);
    // antds Randfuge (`marginXS`, an der Blase an JEDEM Knopf) fiele sonst zu `gap` hinzu.
    expect(regelMit(/margin-inline-start:\s*0;/)).toEqual([
      ':root .ant-modal-confirm .ant-modal-confirm-btns .ant-btn',
      ':root .ant-popconfirm .ant-popconfirm-buttons .ant-btn',
    ]);
  });
});

/**
 * Die Feldmeldung eines Formulars (`.ant-form-item-explain-error`) schreibt ihren TEXT in antds
 * `colorError` = `alarm`, am Tag 5,67 : 1 auf `grund` und damit unter dem Tagesboden 7 : 1.
 * Roter TEXT nimmt `alarmText` (LFH-618). Der Komponententoken trifft nur das Formular;
 * `colorError` global umzustellen färbte auch Gefahrknöpfe und Ränder, und dort ist die
 * Füllfarbe richtig.
 */
describe('Feldmeldung: Text in alarmText (LFH-667)', () => {
  it.each([
    ['Tag', farbenHell],
    ['Nacht', farbenDunkel],
  ])('%s: das Formular liest colorError = alarmText', (_modus, farben) => {
    // `toMatchObject`: LFH-652 setzt am Formular zusätzlich `colorWarning = achtungText`.
    expect(antdKomponenten(farben, 'kompakt').Form).toMatchObject({ colorError: farben.alarmText });
  });

  it.each([
    ['Tag', farbenHell],
    ['Nacht', farbenDunkel],
  ])('%s: das globale colorError bleibt die Füllfarbe alarm', (_modus, farben) => {
    expect(antdToken(farben)?.colorError).toBe(farben.alarm);
  });
});

describe('Zeichenplatte (LFH-836)', () => {
  // Die Zeichen der Bibliothek tragen schwarze Tinte (`ink`); nachts verschwände sie auf dem
  // dunklen Paneel. Picker-Kacheln und Inspector-Kachel legen das Zeichen deshalb auf die Platte.
  it('ist am Tag durchsichtig: Kachel und Paneel sehen aus wie zuvor', () => {
    expect(farbenHell.zeichenPlatte).toBe('transparent');
  });

  it('trägt nachts schwarze Tinte mit mindestens 7 : 1 und hebt sich vom Paneel ab', () => {
    expect(kontrast('#000000', farbenDunkel.zeichenPlatte)).toBeGreaterThanOrEqual(7);
    expect(kontrast(farbenDunkel.zeichenPlatte, farbenDunkel.paneel)).toBeGreaterThanOrEqual(3);
    expect(kontrast(farbenDunkel.zeichenPlatte, farbenDunkel.flaeche3)).toBeGreaterThanOrEqual(3);
  });
});

/**
 * Vier Flächenstufen (Change `eon26eat-farbe-entlasten`, D5; Spec `farbrollen-kontrast`, „Vier
 * Flächenstufen mit Mindestabstand“): die sechs Flächenrollen belegen je Modus höchstens vier
 * Werte, und zwei benachbarte Werte liegen mindestens 1,10 : 1 auseinander. Vorher lagen nachts
 * sechs Werte zwischen 1,01 und 1,05 : 1 auseinander, gewählt und ruhend waren kaum zu trennen.
 */
const FLAECHENROLLEN = ['grund', 'paneel', 'kopf', 'flaeche', 'flaeche2', 'flaeche3'] as const;
const FLAECHENSTUFEN_HOECHSTENS = 4;
const FLAECHENSCHRITT_MINDESTENS = 1.1;

/** Verschiedene Flächenwerte eines Modus, nach Helligkeit sortiert, mit den Rollen je Wert. */
function flaechenstufen(farben: Record<(typeof FLAECHENROLLEN)[number], string>) {
  const jeWert = new Map<string, string[]>();
  for (const rolle of FLAECHENROLLEN) {
    const wert = farben[rolle].toLowerCase();
    jeWert.set(wert, [...(jeWert.get(wert) ?? []), rolle]);
  }
  return [...jeWert.entries()]
    .map(([wert, rollen]) => ({ wert, rollen }))
    .sort((a, b) => kontrast(a.wert, '#000000') - kontrast(b.wert, '#000000'));
}

describe('Vier Flächenstufen mit Mindestabstand (eon26eat D5)', () => {
  for (const [modus, farben] of [
    ['Nacht', farbenDunkel],
    ['Tag', farbenHell],
  ] as const) {
    it(`${modus}: höchstens ${FLAECHENSTUFEN_HOECHSTENS} Flächenwerte`, () => {
      const stufen = flaechenstufen(farben);
      expect(
        stufen.length,
        `Flächenwerte: ${stufen.map((s) => `${s.wert} (${s.rollen.join(', ')})`).join(' · ')}`,
      ).toBeLessThanOrEqual(FLAECHENSTUFEN_HOECHSTENS);
    });

    it(`${modus}: benachbarte Stufen liegen mindestens 1,10 : 1 auseinander`, () => {
      const stufen = flaechenstufen(farben);
      for (let i = 1; i < stufen.length; i++) {
        const k = kontrast(stufen[i - 1].wert, stufen[i].wert);
        expect(
          k,
          `${stufen[i - 1].rollen.join('=')} → ${stufen[i].rollen.join('=')}: ${k.toFixed(3)}`,
        ).toBeGreaterThanOrEqual(FLAECHENSCHRITT_MINDESTENS);
      }
    });
  }

  it('Gegenprobe: ein fünfter Wert und ein zu kleiner Schritt fallen auf', () => {
    const fuenf = {
      grund: '#08090b',
      paneel: '#0a0c0e',
      kopf: '#151719',
      flaeche: '#151719',
      flaeche2: '#1f2123',
      flaeche3: '#27292b',
    };
    expect(flaechenstufen(fuenf).length).toBe(5);
    expect(kontrast('#08090b', '#0a0c0e')).toBeLessThan(FLAECHENSCHRITT_MINDESTENS);
  });
});
