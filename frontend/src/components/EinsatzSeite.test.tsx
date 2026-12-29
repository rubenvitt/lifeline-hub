import { useRef } from 'react';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import userEvent from '@testing-library/user-event';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Link } from 'react-router';
import { Breadcrumb, Button, ConfigProvider, Form, Input, theme } from 'antd';
import type { EinsatzAnzeige } from '../api/types';
import {
  ArbeitsmodusProvider,
  EinsatzRahmenProvider,
  ImEinsatzRahmenProvider,
  type Arbeitsmodus,
} from '../einsatz/EinsatzRahmenKontext';
import { HandyRahmen } from '../test/HandyRahmen';
import { setzeViewportBreite, VIEWPORT_STANDARD } from '../test/viewport';
import {
  CommandPaletteProvider,
  useTastaturEbene,
} from '../command-palette/CommandPaletteProvider';
import type { TastaturAktionen } from '../command-palette/typen';
import { renderMitProviders } from '../test/utils';
import { dichten } from '../theme/tokens';
import EinsatzSeite, {
  ortspfadStil,
  seitenBreiteMax,
  seitenkopfStil,
  titelblockStil,
} from './EinsatzSeite';

/**
 * Attrappe für die Palettenbefehle (LFH-391 · B5): `src/test/setup.ts` fährt MSW mit
 * `onUnhandledFrame: 'error'`, und das echte `useBefehle` forderte `/api/incidents` an.
 *
 * Gegriffen wird über `#cmd-tastatur:<id>`, nicht über den Wortlaut (der ist in
 * `befehle.test.ts` gepinnt). `modul:etb` steht fest darin, damit „die Option fehlt" von „die
 * Palette ist gar nicht offen" unterscheidbar bleibt.
 *
 * Dateiweit, wie `vi.mock` es erzwingt: die übrigen Aussagen rendern ohne Provider, wo
 * `useTastaturEbene` ein No-op ist.
 */
vi.mock('../command-palette/useBefehle', () => ({
  useBefehle: (aktionen: TastaturAktionen = {}) => [
    { id: 'modul:etb', gruppe: 'module', label: 'ETB', ausfuehren: vi.fn() },
    ...Object.entries(aktionen).map(([id, ausfuehren]) => ({
      id: `tastatur:${id}`,
      gruppe: 'aktionen',
      label: id,
      ausfuehren,
    })),
  ],
}));

const hier = dirname(fileURLToPath(import.meta.url));
const seiteCss = readFileSync(join(hier, 'EinsatzSeite.css'), 'utf-8');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('EinsatzSeite', () => {
  it('rendert Breadcrumb, Titel (level 4), Beschreibung, Aktionen, Hinweis und Children', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite
        breadcrumb={<nav>Einsätze / Personen</nav>}
        titel="Personen"
        beschreibung="Betreute und vermisste Personen"
        aktionen={<Button type="primary">Anlegen</Button>}
        hinweis={<div>Nur lesend</div>}
      >
        <div>Seiteninhalt</div>
      </EinsatzSeite>,
    );
    const heading = screen.getByRole('heading', { name: 'Personen' });
    // Gleiche Ebene wie `AdminPage` — eine Seite ist eine Seite (Spec §3.1).
    expect(heading.tagName).toBe('H1');
    expect(screen.getByText('Einsätze / Personen')).toBeInTheDocument();
    expect(screen.getByText('Betreute und vermisste Personen')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anlegen' })).toBeInTheDocument();
    expect(screen.getByText('Nur lesend')).toBeInTheDocument();
    expect(screen.getByText('Seiteninhalt')).toBeInTheDocument();
    // Die Seitenkopfleiste trägt Titel und Aktionen in EINER Leiste.
    const leiste = container.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    expect(leiste).toContainElement(heading);
    expect(leiste).toContainElement(screen.getByRole('button', { name: 'Anlegen' }));
    // 16/600 (LLH-2044) — über dem Lauftext, die Ebene bleibt h1.
    expect(heading).toHaveStyle({ fontSize: '16px', fontWeight: '600' });
    // Ein Haken für den Druck (LFH-893): eine Druckwurzel kann die Bildschirmhilfe ausblenden.
    expect(container.querySelector('[data-lfh="seiten-beschreibung"]')).toHaveTextContent(
      'Betreute und vermisste Personen',
    );
  });

  it('die Kopfaktionen sind eine Knopfreihe mit Abstand md (LLH-1973)', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite
        titel="Personal"
        aktionen={
          <>
            <Button type="primary">Disponieren</Button>
            <Button>Ad-hoc-Person</Button>
          </>
        }
      >
        <div>x</div>
      </EinsatzSeite>,
    );
    const aktionen = container.querySelector<HTMLElement>('[data-lfh="seitenkopf-aktionen"]')!;
    // Nacktes `ConfigProvider`: antds Vorgabe `padding` = 16 (Stufe md), `marginSM` = 12.
    expect(aktionen.style.gap).toBe(`${theme.getDesignToken().padding}px`);
    expect(aktionen).toContainElement(screen.getByRole('button', { name: 'Ad-hoc-Person' }));
  });

  it('zeigt ein optionales Meta neben dem Titel, in der Textschrift mit gleich breiten Ziffern (LLH-2046)', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite titel="Lagebericht" meta="Nr. 12">
        <div>x</div>
      </EinsatzSeite>,
    );
    const leiste = container.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    const meta = screen.getByText('Nr. 12');
    expect(leiste).toContainElement(meta);
    expect(meta.style.fontFamily).not.toContain('Mono');
    expect(meta.style.fontVariantNumeric).toBe('tabular-nums');
  });

  it('zieht die Kopfleiste über die Seitenrinne, die Lesebreite gilt dem Inhalt', () => {
    // Über die REINE Stilfunktion: cssstyle (jsdom) verwirft logische Kurzschreibweisen mit `var()`.
    const token = { margin: 11, marginLG: 18, paddingXS: 3 };
    const vollbreit = seitenkopfStil(token, { linie: '#LINIE' }, true);
    // Derselbe negative Rand wie die ETB-Erfassungsleiste; der Innenrand nimmt die Rinne wieder auf.
    expect(vollbreit.marginInline).toBe('calc(-1 * var(--lfh-seiten-polsterung))');
    expect(vollbreit.marginTop).toBe('calc(-1 * var(--lfh-seiten-polsterung))');
    expect(vollbreit.paddingInline).toBe('var(--lfh-seiten-polsterung)');
    expect(vollbreit.minHeight).toBe(44);
    expect(vollbreit.borderBottom).toBe('1px solid #LINIE');
    // Gegenprobe: in einer Spalte (AdminPage) KEIN negativer Rand.
    expect(seitenkopfStil(token, { linie: '#LINIE' }, false).marginInline).toBeUndefined();
  });

  it('füllt ohne Angabe die volle Inhaltsbreite; schmal nur ausdrücklich', () => {
    // Vollbreit ist die Vorgabe. Die WURZEL ist ohnehin vollbreit; eine Grenze trägt der
    // Inhaltsbereich. Pixel als LITERALE — aus `flaeche` gelesen prüfte der Test den Token gegen
    // sich selbst.
    const inhalt = (c: HTMLElement) => c.querySelector<HTMLElement>('[data-lfh="seiten-inhalt"]')!;

    const voll = renderMitProviders(
      <EinsatzSeite titel="Voll">
        <div>x</div>
      </EinsatzSeite>,
    );
    expect(inhalt(voll.container).style.maxWidth).toBe('');
    voll.unmount();

    const schmal = renderMitProviders(
      <EinsatzSeite titel="Schmal" breite="schmal">
        <div>x</div>
      </EinsatzSeite>,
    );
    expect(inhalt(schmal.container).style.maxWidth).toBe('900px');
  });

  it('löst die Breite rein auf — voll ist keine Grenze, nicht 100 %', () => {
    expect(seitenBreiteMax('voll')).toBeUndefined();
    expect(seitenBreiteMax('schmal')).toBe(900);
  });

  it('zeigt den Query-Datenstand im Seitenkopf', () => {
    const zeit = new Date(2026, 5, 10, 14, 7).getTime();
    renderMitProviders(
      <EinsatzSeite titel="Liste" dataUpdatedAt={zeit}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    expect(screen.getByText('Stand 101407')).toBeInTheDocument();
  });

  // LFH-723: die Kennzeichnung „offline" folgt dem Online-Zustand des Browsers; keine Seite
  // reicht dafür etwas durch.
  it('kennzeichnet den Datenstand, solange der Browser offline ist', async () => {
    const zeit = new Date(2026, 5, 10, 14, 32).getTime();
    renderMitProviders(
      <EinsatzSeite titel="Liste" dataUpdatedAt={zeit}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    expect(screen.getByText('Stand 101432')).toBeInTheDocument();
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    expect(await screen.findByText('Stand 101432 · offline')).toBeInTheDocument();
    onLine.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    expect(await screen.findByText('Stand 101432')).toBeInTheDocument();
    onLine.mockRestore();
  });

  // LFH-373: eine Seite mit Datenstand reicht vor dem ersten Abruf `0` durch, dann steht der
  // Platzhalter; eine Seite ohne Datenstand bekommt keinen. Meta und Stand sind EINE Gruppe mit
  // eigener Zeile unter `md`: die hält der Platzhalter, und eine spät eintreffende Meta wächst
  // darin, statt etwas umzubrechen.
  it('fasst Meta und Datenstand zu einer Gruppe, die unter md eine eigene Zeile hat', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite titel="Liste" meta="8 Einträge" dataUpdatedAt={0}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    const gruppe = container.querySelector('.lfh-seitenkopf__meta') as HTMLElement;
    expect(gruppe).not.toBeNull();
    expect(gruppe).toHaveTextContent('8 Einträge');
    expect(gruppe.querySelector('[data-lfh="datenstand-platzhalter"]')).not.toBeNull();
    // Die Gruppe selbst DARF umbrechen, nur ihre Teile nicht: eine lange Meta liefe bei 390 px
    // sonst quer über die Seite.
    expect(gruppe.style.flexWrap).toBe('wrap');
    expect(gruppe.style.minWidth).toBe('0px');
    for (const teil of Array.from(gruppe.children) as HTMLElement[]) {
      expect(teil.style.whiteSpace).toBe('nowrap');
    }
    // Vitest fährt mit `css: false` — die Regel wird am Quelltext gepinnt.
    const regel = seiteCss.match(/@media\s*\(max-width:\s*767\.98px\)\s*\{([^}]*\{[^}]*\})/);
    expect(regel, 'EinsatzSeite.css trägt die Schmal-Regel').not.toBeNull();
    expect(regel![1]).toContain('.lfh-seitenkopf__meta');
    expect(regel![1]).toMatch(/flex-basis:\s*100%/);
  });

  // LLH-1463: der Platzhalter hält seinen Platz auch ab `md`. Sonst kam der Stand dort allein nach,
  // und in `handschuh` brachen die Aktionen um (`e2e/rahmen-cls-dichte.spec.ts`).
  it('blendet den Datenstand-Platzhalter in keiner Breite aus', () => {
    expect(seiteCss).not.toMatch(/datenstand-platzhalter[^{]*\{[^}]*display:\s*none/);
  });

  // LLH-1463 (`einsatzauswahl-cls.spec.ts`): kommt die Meta mit den Daten, rückte derselbe Knoten
  // seitwärts und zählte als Sprung. Platzhalter und Stand sind deshalb zwei Knoten.
  it('ersetzt den Platzhalter durch einen neuen Knoten, statt ihn zu verschieben', () => {
    const { container, rerender } = renderMitProviders(
      <EinsatzSeite titel="Liste" dataUpdatedAt={0}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    const huelle = container.querySelector('[data-lfh="datenstand-platzhalter"]')!.parentElement;
    rerender(
      <EinsatzSeite titel="Liste" meta="8 Einträge" dataUpdatedAt={Date.now()}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    const stand = container.querySelector('[data-stand]');
    expect(stand).not.toBeNull();
    expect(huelle!.isConnected).toBe(false);
    expect(stand!.parentElement).not.toBe(huelle);
  });

  // LLH-1463: eine Meta, die erst mit den Daten kommt, hält ihren Platz über ihre Form.
  it('hält mit metaPlatzhalter die Breite der Meta frei und ersetzt ihn durch einen neuen Knoten', () => {
    const { container, rerender } = renderMitProviders(
      <EinsatzSeite titel="Tiere" metaPlatzhalter="0 Tiere" dataUpdatedAt={0}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    const platz = container.querySelector('[data-lfh="meta-platzhalter"]') as HTMLElement;
    expect(platz).not.toBeNull();
    expect(platz).toHaveTextContent('0 Tiere');
    expect(platz).toHaveAttribute('aria-hidden', 'true');
    expect(platz.style.visibility).toBe('hidden');
    expect(platz.closest('.lfh-seitenkopf__meta')).not.toBeNull();
    rerender(
      <EinsatzSeite titel="Tiere" meta="12 Tiere" metaPlatzhalter="0 Tiere" dataUpdatedAt={0}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    expect(container.querySelector('[data-lfh="meta-platzhalter"]')).toBeNull();
    expect(platz.isConnected).toBe(false);
    expect(screen.getByText('12 Tiere')).toBeVisible();
  });

  it('stellt den Meta-Zusatz (Stärke, LLH-1786) in die Meta-Gruppe, hinter die Meta', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite
        titel="Fahrzeuge"
        meta="3 Fahrzeuge"
        metaZusatz={<span data-testid="staerke">Stärke 0/1/2//3</span>}
      >
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    const gruppe = container.querySelector<HTMLElement>('.lfh-seitenkopf__meta')!;
    const zusatz = screen.getByTestId('staerke');
    expect(gruppe.contains(zusatz)).toBe(true);
    // Folge Meta → Zusatz, und der Zusatz steht nicht in der Mono-Meta selbst.
    expect(gruppe.textContent).toMatch(/^3 Fahrzeuge.*Stärke/);
    expect(screen.getByText('3 Fahrzeuge').contains(zusatz)).toBe(false);
  });

  it('rendert die Meta-Gruppe auch, wenn nur der Meta-Zusatz steht', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite titel="Einheiten" metaZusatz={<span>Stärke</span>}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    expect(container.querySelector('.lfh-seitenkopf__meta')).toHaveTextContent('Stärke');
  });

  it('rendert ohne Meta und ohne Datenstand keine leere Gruppe', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite titel="Liste">
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    expect(container.querySelector('.lfh-seitenkopf__meta')).toBeNull();
  });

  it('hält den Platz für den Datenstand frei, solange die Seite noch lädt', () => {
    const { container, unmount } = renderMitProviders(
      <EinsatzSeite titel="Liste" dataUpdatedAt={0}>
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    expect(container.querySelector('[data-lfh="datenstand-platzhalter"]')).not.toBeNull();
    unmount();
    const ohne = renderMitProviders(
      <EinsatzSeite titel="Liste">
        <div>Inhalt</div>
      </EinsatzSeite>,
    );
    expect(ohne.container.querySelector('[data-lfh="datenstand-platzhalter"]')).toBeNull();
  });

  /**
   * Die Regel gegen „Schäden › Schäden": der letzte Pfadeintrag wird ausgeblendet, weil der Titel
   * ihn trägt. Vitest fährt mit `css: false`, deshalb ein Quelltext-Pin. Der Trenner davor darf
   * NICHT mit verschwinden: er ist der Chevron vor dem Titel.
   */
  it('blendet im Ortspfad genau den letzten EINTRAG aus, nicht den Trenner davor', () => {
    const regel = seiteCss.match(/([^{}]+)\{\s*display:\s*none;\s*\}/);
    expect(regel, 'EinsatzSeite.css trägt die Ausblendregel').not.toBeNull();
    const selektor = regel![1].trim();
    expect(selektor).toContain('.lfh-seitenkopf__pfad');
    expect(selektor).toContain('li:last-child');
    expect(selektor).toContain(':not(.ant-breadcrumb-separator)');
  });

  /**
   * LFH-909: jeder Pfad-Link hält die Dichte-Staffel. Die Stilfunktion liefert den Boden als
   * aufgelösten Pixelwert; die Böden stehen als LITERALE, aus `dichten` gelesen prüfte der Test
   * den Token gegen sich selbst. Ob der Link die Höhe im Layout erreicht, misst Gate 3.
   */
  it('gibt dem Ortspfad den Boden der Stufe als Variable (30 / 48 / 72 px)', () => {
    const tokenFuer = (s: keyof typeof dichten) => ({
      controlHeight: dichten[s].zeilenhoehe,
      controlHeightSM: dichten[s].kleineZeilenhoehe,
    });
    const ziel = (s: keyof typeof dichten) =>
      (ortspfadStil(tokenFuer(s)) as Record<string, unknown>)['--lfh-ortspfad-ziel'];
    expect(ziel('kompakt')).toBe('30px');
    expect(ziel('komfortabel')).toBe('48px');
    expect(ziel('handschuh')).toBe('72px');
  });

  /**
   * LLH-1798: ein Pfad-Link ist mindestens so breit wie ein Knopf der Stufe (kleine Steuerhöhe),
   * auch bei einem kurzen Wort wie „ETB“. Literale wie oben; die Breite im Layout misst Gate 3.
   */
  it('gibt dem Ortspfad die Mindestbreite der Stufe als Variable (24 / 48 / 72 px)', () => {
    const tokenFuer = (s: keyof typeof dichten) => ({
      controlHeight: dichten[s].zeilenhoehe,
      controlHeightSM: dichten[s].kleineZeilenhoehe,
    });
    const breite = (s: keyof typeof dichten) =>
      (ortspfadStil(tokenFuer(s)) as Record<string, unknown>)['--lfh-ortspfad-breite'];
    expect(breite('kompakt')).toBe('24px');
    expect(breite('komfortabel')).toBe('48px');
    expect(breite('handschuh')).toBe('72px');
  });

  /**
   * LLH-1278: der Titelblock hängt oben und hat die Höhe einer Zeile der Stufe. Eine höhere
   * Aktion (Segmentleiste) lässt die Leiste nach unten wachsen, ohne den Titel zu verschieben.
   * Böden als Literale: kompakt der 44-px-Boden ohne Polster und Haarlinie (44 − 2 · 4 − 1), sonst
   * die Treffhöhe; mit 38 wüchse der Kopf in `kompakt` auf 45 px (`e2e/gate3-trefflaeche.spec.ts`).
   * Ob der Titel im Layout stehen bleibt, misst `e2e/kraefte-seitenkopf.spec.ts`.
   */
  it('hängt den Titelblock oben ein, eine Zeile der Stufe hoch (35 / 48 / 72 px)', () => {
    const tokenFuer = (s: keyof typeof dichten) => ({
      controlHeight: dichten[s].zeilenhoehe,
      paddingXS: dichten[s].abstand.xs,
      marginXS: dichten[s].abstand.xs,
    });
    for (const [stufe, boden] of [
      ['kompakt', 35],
      ['komfortabel', 48],
      ['handschuh', 72],
    ] as const) {
      const stil = titelblockStil(tokenFuer(stufe));
      expect(stil.alignSelf, stufe).toBe('flex-start');
      expect(stil.minHeight, stufe).toBe(boden);
      // Die Titelzeile selbst hält dieselbe Höhe (LLH-1786): bricht die Meta unter den Titel, steht
      // der Titel weiter mittig in SEINER Zeile, statt mit dem Block nach oben zu rutschen.
      expect((stil as Record<string, unknown>)['--lfh-titelzeile'], stufe).toBe(`${boden}px`);
      expect(stil.alignContent, stufe).toBeUndefined();
      // Inline überstimmte eine Mindestbreite die 20rem ab `md` (LLH-2540): sie steht nur im CSS.
      expect(stil.minWidth, stufe).toBeUndefined();
    }
  });

  it('hält ab md die Titelzeile auf ihrer Höhe und stapelt die Zeilen oben (Quelltext-Pin)', () => {
    const abMd = seiteCss.slice(seiteCss.lastIndexOf('@media (min-width: 768px)'));
    expect(abMd).toMatch(/\.lfh-seitenkopf__titelblock\s*\{[^}]*align-content:\s*flex-start/);
    expect(abMd).toMatch(/\.lfh-seitenkopf__titelblock\s*\{[^}]*min-width:\s*min\(100%,\s*20rem\)/);
    expect(abMd).toMatch(
      /\.lfh-seitenkopf__titelblock > h1\s*\{[^}]*min-height:\s*var\(--lfh-titelzeile/,
    );
  });

  it('setzt den Boden am Wrapper des Ortspfads', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite titel="Befehl" breadcrumb={<nav>Einsätze</nav>}>
        <div>x</div>
      </EinsatzSeite>,
    );
    const pfad = container.querySelector<HTMLElement>('.lfh-seitenkopf__pfad')!;
    expect(pfad.style.getPropertyValue('--lfh-ortspfad-ziel')).toMatch(/^\d+px$/);
  });

  /**
   * Quelltext-Pin der Pfad-Link-Regel (Vitest fährt mit `css: false`): antd setzt den Link auf
   * `height: fontHeight` (20 px bei 12-px-Schrift). Die Regel hebt das auf, liest den Boden aus der
   * Variable und hält die Hover-Fläche auf der Textzeile. `:root` macht sie unabhängig von der
   * Reihenfolge der Stile.
   */
  it('hebt den Pfad-Link auf den Boden, ohne die Schrift anzufassen', () => {
    const regel = seiteCss.match(
      /:root \.lfh-seitenkopf__pfad \.ant-breadcrumb-item a\s*\{([^}]*)\}/,
    );
    expect(regel, 'EinsatzSeite.css trägt die Pfad-Link-Regel').not.toBeNull();
    const koerper = regel![1];
    expect(koerper).toMatch(/height:\s*auto/);
    expect(koerper).toMatch(/min-height:\s*var\(--lfh-ortspfad-ziel\)/);
    // Durchsichtiger Rand statt Polster: die Hinterlegung behält antds seitliches Polster.
    expect(koerper).toMatch(/border-block:[^;]*transparent/);
    expect(koerper).toMatch(/background-clip:\s*padding-box/);
    expect(koerper).not.toMatch(/padding-block/);
    expect(koerper).not.toMatch(/font-size/);
    const liste = seiteCss.match(/:root \.lfh-seitenkopf__pfad \.ant-breadcrumb ol\s*\{([^}]*)\}/);
    expect(liste, 'EinsatzSeite.css mittet die Pfadliste').not.toBeNull();
    expect(liste![1]).toMatch(/align-items:\s*center/);
  });

  it('löst über einen Header-Button (außerhalb des Form) das Speichern via form.submit() aus', async () => {
    const onFinish = vi.fn();
    function Harness() {
      const [form] = Form.useForm();
      return (
        <EinsatzSeite
          titel="Titel"
          aktionen={
            <Button type="primary" onClick={() => form.submit()}>
              Speichern
            </Button>
          }
        >
          <Form form={form} onFinish={onFinish}>
            <Form.Item name="feld" initialValue="wert">
              <Input aria-label="feld" />
            </Form.Item>
          </Form>
        </EinsatzSeite>
      );
    }
    renderMitProviders(<Harness />);
    await userEvent.click(screen.getByRole('button', { name: 'Speichern' }));
    expect(onFinish).toHaveBeenCalledWith({ feld: 'wert' });
  });

  it('warnt in Dev, wenn der Aktionen-Slot mehr als eine Primäraktion trägt', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderMitProviders(
      <EinsatzSeite
        titel="Personen"
        aktionen={
          <>
            <Button type="primary">Anlegen</Button>
            <Button type="primary">Importieren</Button>
          </>
        }
      >
        <div>x</div>
      </EinsatzSeite>,
    );
    expect(warn).toHaveBeenCalled();
    expect(warn.mock.calls[0][0]).toMatch(/Primäraktion/);
  });

  it('warnt auch bei einer einzigen Primäraktion in `aktionen`: Sie gehört nach `haupt`', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderMitProviders(
      <EinsatzSeite titel="Personen" aktionen={<Button type="primary">Anlegen</Button>}>
        <div>x</div>
      </EinsatzSeite>,
    );
    expect(warn.mock.calls[0]?.[0]).toMatch(/`haupt`/);
  });

  it('stellt `haupt` hinter `aktionen`, als Funktion dorthin, wo die Seite sie setzt', () => {
    const haupt = <Button type="primary">Anlegen</Button>;
    const reihe = () =>
      [...document.querySelectorAll('[data-lfh="seitenkopf-aktionen"] button')].map(
        (e) => e.textContent,
      );
    const { rerender } = renderMitProviders(
      <EinsatzSeite titel="Personen" aktionen={<Button>Filter</Button>} haupt={haupt}>
        x
      </EinsatzSeite>,
    );
    expect(reihe()).toEqual(['Filter', 'Anlegen']);
    rerender(
      <EinsatzSeite
        titel="Personen"
        aktionen={(h) => (
          <>
            {h}
            <Button>Filter</Button>
          </>
        )}
        haupt={haupt}
      >
        x
      </EinsatzSeite>,
    );
    expect(reihe()).toEqual(['Anlegen', 'Filter']);
    rerender(
      <EinsatzSeite titel="Personen" haupt={haupt}>
        x
      </EinsatzSeite>,
    );
    expect(reihe()).toEqual(['Anlegen']);
    rerender(<EinsatzSeite titel="Personen">x</EinsatzSeite>);
    expect(document.querySelector('[data-lfh="seitenkopf-aktionen"]')).toBeNull();
  });

  it('schweigt bei genau einer Primäraktion neben Nebenaktionen', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    renderMitProviders(
      <EinsatzSeite
        titel="Personen"
        aktionen={<Button>Exportieren</Button>}
        haupt={<Button type="primary">Anlegen</Button>}
      >
        {/* Ein Primär-Button IM Inhalt ist erlaubt — die Regel gilt nur für den Kopf. */}
        <Button type="primary">Speichern</Button>
      </EinsatzSeite>,
    );
    expect(warn).not.toHaveBeenCalled();
  });
});

/**
 * Seitenweite Tastatur-Ebene (LFH-391 · B5): eine flache Seitenebene über den tiefen
 * Werkzeugleisten der Ebenenkette.
 */
describe('EinsatzSeite · Seitenebene der Kommandopalette', () => {
  function oeffnen(neueZeile?: () => void) {
    return renderMitProviders(
      <CommandPaletteProvider>
        <EinsatzSeite titel="Schäden" neueZeile={neueZeile}>
          <button type="button">Inhalt</button>
        </EinsatzSeite>
      </CommandPaletteProvider>,
    );
  }

  it('reicht `neueZeile` als Aktion der Seitenebene durch', async () => {
    const u = userEvent.setup();
    const neueZeile = vi.fn();
    oeffnen(neueZeile);

    // Der Fokus muss VOR Strg+K in der Seite liegen: nur dann enthält die Ebenenkette die
    // Seitenebene. Ohne Fokus trüge sie der Anzeige-Fallback, und der Test prüfte diesen.
    await u.click(screen.getByRole('button', { name: 'Inhalt' }));
    await u.keyboard('{Control>}k{/Control}');

    const option = await waitFor(() => {
      const o = document.getElementById('cmd-tastatur:neue-zeile');
      expect(o).not.toBeNull();
      return o!;
    });
    await u.click(option);
    expect(neueZeile).toHaveBeenCalledTimes(1);
  });

  /**
   * Eine Werkzeugleiste tief IN der Seite — Zeuge dafür, dass die Seitenebene ohne `neueZeile`
   * gar nicht erst entsteht.
   */
  function Werkzeugzeile({ zuruecksetzen }: { zuruecksetzen: () => void }) {
    const wurzel = useRef<HTMLDivElement>(null);
    useTastaturEbene({
      name: 'Werkzeugzeile',
      wurzel,
      aktionen: { 'filter-zuruecksetzen': zuruecksetzen },
    });
    return (
      <div ref={wurzel}>
        <button type="button">Werkzeug</button>
      </div>
    );
  }

  /**
   * Der `aktiv`-Riegel — NICHT über „die Option `neue-zeile` fehlt" geprüft, das garantiert schon
   * `verschmelzeAktionen`.
   *
   * Sichtbar wird er am Anzeige-FALLBACK: eine registrierte Seitenebene enthält den Fokus fast
   * immer und verdrängt den Fallback. Ohne Riegel bliebe die Gruppe „Aktionen" auf jeder
   * Detailseite ohne Anlegen-Aktion leer, obwohl die Werkzeugleiste darunter etwas anbietet.
   */
  it('lässt ohne `neueZeile` die Aktion einer inneren Ebene im Fallback stehen', async () => {
    const u = userEvent.setup();
    renderMitProviders(
      <CommandPaletteProvider>
        <EinsatzSeite titel="Schäden">
          <Werkzeugzeile zuruecksetzen={vi.fn()} />
          <button type="button">Inhalt</button>
        </EinsatzSeite>
      </CommandPaletteProvider>,
    );

    // Fokus IN der Seite, aber außerhalb der Werkzeugzeile: dort belegte eine (leere) Seitenebene
    // die Kette.
    await u.click(screen.getByRole('button', { name: 'Inhalt' }));
    await u.keyboard('{Control>}k{/Control}');

    await waitFor(() => expect(document.getElementById('cmd-modul:etb')).not.toBeNull());
    expect(document.getElementById('cmd-tastatur:filter-zuruecksetzen')).not.toBeNull();
  });

  it('registriert ohne die Prop keine Ebene', async () => {
    const u = userEvent.setup();
    oeffnen(undefined);

    await u.click(screen.getByRole('button', { name: 'Inhalt' }));
    await u.keyboard('{Control>}k{/Control}');

    // Positivhälfte: die Palette steht offen und rendert Optionen, sonst belegte das `null` unten
    // nur, dass nichts auf ist.
    await waitFor(() => expect(document.getElementById('cmd-modul:etb')).not.toBeNull());
    expect(document.getElementById('cmd-tastatur:neue-zeile')).toBeNull();
  });

  /**
   * LFH-373: ein angepinnter Seitenfuß steht als LETZTES Kind der Seitenwurzel, nach dem Inhalt.
   * Ein `position: sticky; bottom: 0` steigt nie über die Oberkante seines Elternblocks; als Kind
   * der Wurzel beginnt dieser mit dem Seitenkopf.
   */
  it('stellt die Bereichsleiste in den Kopf über die Arbeitsfläche (LLH-1133)', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite
        titel="UHS Nord"
        hinweis={<div data-testid="hinweis">Grund</div>}
        bereiche={<div data-testid="bereiche">Belegung · Material</div>}
        fensterInhalt={{ inhalt: <div data-testid="flaeche">Grundriss</div> }}
      >
        {null}
      </EinsatzSeite>,
    );
    const bereiche = screen.getByTestId('bereiche');
    const kopf = container.querySelector('[data-lfh="seitenkopf"]')!;
    // Nach Kopf und Hinweis, vor der Arbeitsfläche: Teil dessen, was `FensterRahmen` als Kopf misst.
    expect(kopf.compareDocumentPosition(bereiche) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      screen.getByTestId('hinweis').compareDocumentPosition(bereiche) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      bereiche.compareDocumentPosition(screen.getByTestId('flaeche')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // Kopf und Leiste stehen im selben ersten Kind des Rahmens: der Rahmen misst beide.
    const kopfteil = kopf.parentElement!;
    expect(kopfteil.contains(bereiche)).toBe(true);
    expect(kopfteil.contains(screen.getByTestId('flaeche'))).toBe(false);
    // Endet die Seite mit der Arbeitsfläche, steht darunter keine leere Hülle.
    expect(container.querySelector('[data-lfh="seiten-inhalt"]')).toBeNull();
  });

  it('stellt einen Fuß als letztes Kind der Wurzel hinter den Inhalt', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite titel="ETB" fuss={<div data-testid="fuss">Erfassung</div>}>
        <p>Inhalt</p>
      </EinsatzSeite>,
    );
    const fuss = screen.getByTestId('fuss');
    const inhalt = container.querySelector('[data-lfh="seiten-inhalt"]')!;
    expect(inhalt.contains(fuss)).toBe(false);
    expect(fuss.parentElement).toBe(inhalt.parentElement);
    expect(inhalt.parentElement!.lastElementChild).toBe(fuss);
  });
});

describe('EinsatzSeite · Orientierung (LFH-954)', () => {
  const einsatz = (status: 'aktiv' | 'abgeschlossen') =>
    ({ id: 5, bezeichnung: 'Starkregen Nord', status }) as EinsatzAnzeige;

  it('zeigt bei nicht aktivem Einsatz „Einsatzstatus <Etikett>“ neben dem Titel, nicht im h1', () => {
    renderMitProviders(
      <EinsatzRahmenProvider value={einsatz('abgeschlossen')}>
        <EinsatzSeite titel="Tiere">
          <div>x</div>
        </EinsatzSeite>
      </EinsatzRahmenProvider>,
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Tiere$/);
    expect(screen.getByTestId('einsatzstatus')).toHaveTextContent('Einsatzstatus');
    expect(screen.getByTestId('einsatzstatus')).toHaveTextContent('Abgeschlossen');
    // Wort aus dem Statusfarb-Vertrag, nicht der Wire-Wert: `data-rolle` belegt den Weg über
    // `einsatzStatus` und `Status`.
    expect(screen.getByText('Abgeschlossen').closest('[data-lfh="status"]')).toHaveAttribute(
      'data-ton',
      'neutral',
    );
  });

  it('zeigt bei aktivem Einsatz und ohne Rahmen keinen Einsatzstatus', () => {
    const { unmount } = renderMitProviders(
      <EinsatzRahmenProvider value={einsatz('aktiv')}>
        <EinsatzSeite titel="Tiere">
          <div>x</div>
        </EinsatzSeite>
      </EinsatzRahmenProvider>,
    );
    expect(screen.queryByTestId('einsatzstatus')).toBeNull();
    unmount();
    renderMitProviders(
      <EinsatzSeite titel="Tiere">
        <div>x</div>
      </EinsatzSeite>,
    );
    expect(screen.queryByTestId('einsatzstatus')).toBeNull();
  });

  it('trägt den vollen Wortlaut jedes Pfadeintrags im `title`', async () => {
    const { container } = renderMitProviders(
      <EinsatzSeite
        titel="ETB"
        breadcrumb={
          <Breadcrumb
            items={[
              { title: 'Einsätze' },
              { title: 'Starkregen Nord Abschnitt West' },
              { title: 'ETB' },
            ]}
          />
        }
      >
        <div>x</div>
      </EinsatzSeite>,
    );
    const eintraege = Array.from(
      container.querySelectorAll<HTMLElement>(
        '.lfh-seitenkopf__pfad li:not(.ant-breadcrumb-separator)',
      ),
    );
    await waitFor(() =>
      expect(eintraege.map((li) => li.title)).toEqual([
        'Einsätze',
        'Starkregen Nord Abschnitt West',
        'ETB',
      ]),
    );
  });

  /** Vitest fährt mit `css: false`; ob „Einsätze“ bei 390 ganz bleibt, misst `orientierung.spec.ts`. */
  it('lässt unter md den ersten Pfadeintrag ungekürzt', () => {
    const regel = seiteCss.match(
      /\.lfh-seitenkopf__pfad \.ant-breadcrumb ol > li:first-child\s*\{([^}]*)\}/,
    );
    expect(regel, 'EinsatzSeite.css trägt die Regel für „Einsätze“').not.toBeNull();
    expect(regel![1]).toMatch(/flex-shrink:\s*0/);
  });
});

describe('EinsatzSeite · Ortspfad im Einsatzrahmen (LLH-1728, D6)', () => {
  const pfad = (
    <Breadcrumb items={[{ title: 'Einsätze' }, { title: 'Hochwasser' }, { title: 'Personen' }]} />
  );
  const klasse = () => document.querySelector('.lfh-seitenkopf__pfad')!.className;

  it('im Einsatzrahmen trägt der Ortspfad die Klasse für den Rückweg unter md', () => {
    renderMitProviders(
      <ImEinsatzRahmenProvider value>
        <EinsatzSeite titel="Person" breadcrumb={pfad}>
          <div />
        </EinsatzSeite>
      </ImEinsatzRahmenProvider>,
    );
    expect(klasse()).toContain('lfh-ortspfad--einsatz');
  });

  it('auch solange der Einsatz lädt (kein Einsatz im Rahmenkontext)', () => {
    renderMitProviders(
      <ImEinsatzRahmenProvider value>
        <EinsatzRahmenProvider value={undefined}>
          <EinsatzSeite titel="Person" breadcrumb={pfad}>
            <div />
          </EinsatzSeite>
        </EinsatzRahmenProvider>
      </ImEinsatzRahmenProvider>,
    );
    expect(klasse()).toContain('lfh-ortspfad--einsatz');
  });

  it('außerhalb des Einsatzrahmens bleibt der Ortspfad ohne die Klasse', () => {
    renderMitProviders(
      <EinsatzSeite titel="Profil" breadcrumb={pfad}>
        <div />
      </EinsatzSeite>,
    );
    expect(klasse()).not.toContain('lfh-ortspfad--einsatz');
  });

  it('`ortspfadAbMd` geht vor: unter md gar nichts', () => {
    renderMitProviders(
      <ImEinsatzRahmenProvider value>
        <EinsatzSeite titel="Lagekarte" breadcrumb={pfad} ortspfadAbMd>
          <div />
        </EinsatzSeite>
      </ImEinsatzRahmenProvider>,
    );
    expect(klasse()).toContain('lfh-ortspfad--ab-md');
    expect(klasse()).not.toContain('lfh-ortspfad--einsatz');
  });
});

/**
 * Der Seitenkopf klebt unter der Kopfleiste (zjt7c073 D3). Wann genau, prüft
 * `seitenkopfKleben.test.tsx`; hier, dass die Seite die Entscheidung trägt und eine Vorgabe von
 * außen (ETB) gilt. Die Geometrie misst `e2e/rahmen-stehen-bleiben.spec.ts`.
 */
describe('EinsatzSeite — klebender Seitenkopf', () => {
  it('klebt ab md unter der Kopfleiste, mit Seitengrund über dem Inhalt', () => {
    const { container } = renderMitProviders(<EinsatzSeite titel="Personal">Inhalt</EinsatzSeite>);
    const kopf = container.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    expect(kopf.style.position).toBe('sticky');
    expect(kopf.style.top).toBe('var(--lfh-kopf-oben, 0px)');
    expect(kopf.style.zIndex).toBe('30');
    expect(kopf.style.background).not.toBe('');
  });

  it('klebt nicht, wenn die Seite es ausdrücklich abschaltet (Gegenprobe)', () => {
    const { container } = renderMitProviders(
      <EinsatzSeite titel="ETB" kopfKlebt={false}>
        Inhalt
      </EinsatzSeite>,
    );
    const kopf = container.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    expect(kopf.style.position).toBe('');
  });
});

/**
 * Review zjt7c073 (B4): Mit `fensterInhalt` steckt die Leiste in `FensterRahmen` in einem eigenen
 * Wrapper, der ihr Containing Block ist; kleben kann sie dort nicht. Sie meldet sich dann auch
 * nicht als Rahmenquelle, sonst lägen Fokusabstand und klebende Inhalte um ihre Höhe zu tief.
 */
describe('EinsatzSeite — Arbeitsfläche bis zum Fensterende', () => {
  it('der Seitenkopf klebt nicht und zählt nicht zur Rahmenhöhe', async () => {
    const { readRahmenOben } = await import('./rahmenOben');
    const { container } = renderMitProviders(
      <EinsatzSeite titel="UHS" fensterInhalt={{ inhalt: <div>Grundriss</div> }}>
        {null}
      </EinsatzSeite>,
    );
    const kopf = container.querySelector<HTMLElement>('[data-lfh="seitenkopf"]')!;
    expect(kopf.style.position).toBe('');
    expect(readRahmenOben()).toBe(0);
  });
});

/** Arbeitsmodus (LLH-2305): Einstieg ab `lg` im Seitenkopf, im Modus ohne Ortspfad. */
describe('EinsatzSeite · Arbeitsmodus (LLH-2305)', () => {
  function seite(modus: Partial<Arbeitsmodus>) {
    const voll: Arbeitsmodus = {
      aktiv: false,
      verfuegbar: false,
      einschalten: vi.fn(),
      verlassen: vi.fn(),
      ...modus,
    };
    renderMitProviders(
      <ArbeitsmodusProvider value={voll}>
        <EinsatzSeite breadcrumb={<nav>Einsätze / ETB</nav>} titel="ETB">
          <div>Inhalt</div>
        </EinsatzSeite>
      </ArbeitsmodusProvider>,
    );
    return voll;
  }

  afterEach(() => setzeViewportBreite(VIEWPORT_STANDARD));

  it('bietet ab lg „Arbeitsmodus“ im Seitenkopf an und schaltet damit ein', async () => {
    const modus = seite({ verfuegbar: true });
    const knopf = screen.getByRole('button', { name: 'Arbeitsmodus' });
    expect(document.querySelector('[data-lfh="seitenkopf-aktionen"]')).toContainElement(knopf);
    await userEvent.click(knopf);
    expect(modus.einschalten).toHaveBeenCalledOnce();
  });

  it('unter lg und ohne Merkmal gibt es keinen Einstieg', () => {
    setzeViewportBreite(800);
    seite({ verfuegbar: true });
    expect(screen.queryByRole('button', { name: 'Arbeitsmodus' })).toBeNull();
  });

  it('ohne Merkmal gibt es keinen Einstieg', () => {
    seite({ verfuegbar: false });
    expect(screen.queryByRole('button', { name: 'Arbeitsmodus' })).toBeNull();
  });

  it('im Modus fehlen Ortspfad und Einstieg, der Titel bleibt', () => {
    seite({ verfuegbar: true, aktiv: true });
    expect(screen.queryByText('Einsätze / ETB')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Arbeitsmodus' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'ETB' })).toBeInTheDocument();
  });
});

describe('`haupt` am Handy im neuen Einsatzrahmen', () => {
  const platz = () => screen.getByTestId('haupt-platz');
  const kopfTasten = () =>
    [...document.querySelectorAll('[data-lfh="seitenkopf"] button')].map((e) => e.textContent);

  it('steht im Platz und nicht im Kopf, auch wenn `aktionen` sie selbst setzt', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const haupt = <Button type="primary">Anlegen</Button>;
    const { rerender } = renderMitProviders(
      <HandyRahmen>
        <EinsatzSeite titel="Personen" aktionen={<Button>Filter</Button>} haupt={haupt}>
          x
        </EinsatzSeite>
      </HandyRahmen>,
    );
    expect(platz()).toHaveTextContent(/^Anlegen$/);
    expect(kopfTasten()).toEqual(['Filter']);
    rerender(
      <HandyRahmen>
        <EinsatzSeite
          titel="Personen"
          aktionen={(h) => (
            <>
              {h}
              <Button>Filter</Button>
            </>
          )}
          haupt={haupt}
        >
          x
        </EinsatzSeite>
      </HandyRahmen>,
    );
    expect(platz()).toHaveTextContent(/^Anlegen$/);
    expect(kopfTasten()).toEqual(['Filter']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('trägt dort dieselbe Sperre mit Grund, denselben Ladezustand und dieselbe Handlung', async () => {
    const onClick = vi.fn();
    const seite = (zustand: { disabled?: boolean; loading?: boolean }) => (
      <HandyRahmen>
        <EinsatzSeite
          titel="Personen"
          haupt={
            <>
              <Button type="primary" title="Keine Berechtigung" onClick={onClick} {...zustand}>
                Anlegen
              </Button>
              {zustand.disabled && <span>Stelle geschlossen</span>}
            </>
          }
        >
          x
        </EinsatzSeite>
      </HandyRahmen>
    );
    const { rerender } = renderMitProviders(seite({}));
    const taste = () => within(platz()).getByRole('button', { name: /Anlegen/ });
    await userEvent.click(taste());
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(seite({ disabled: true }));
    expect(taste()).toBeDisabled();
    expect(taste()).toHaveAttribute('title', 'Keine Berechtigung');
    expect(platz()).toHaveTextContent('Stelle geschlossen');
    rerender(seite({ loading: true }));
    expect(taste()).toHaveClass('ant-btn-loading');
  });

  it('dauerhaft gesperrt bleibt sie im Kopf beim Grund, unten bleibt „Als Nächstes“', () => {
    const seite = (isHauptImKopf: boolean) => (
      <HandyRahmen>
        <EinsatzSeite
          titel="Dokumente"
          haupt={
            <Button type="primary" disabled>
              Ablegen
            </Button>
          }
          isHauptImKopf={isHauptImKopf}
        >
          x
        </EinsatzSeite>
      </HandyRahmen>
    );
    const { rerender } = renderMitProviders(seite(true));
    expect(platz()).toBeEmptyDOMElement();
    expect(kopfTasten()).toEqual(['Ablegen']);
    // Lädt noch etwas, ist sie nur vorübergehend gesperrt.
    rerender(seite(false));
    expect(platz()).toHaveTextContent(/^Ablegen$/);
    expect(kopfTasten()).toEqual([]);
  });

  it('ohne Haupttaste oder ohne Schreibrecht bleibt der Platz leer', () => {
    const { rerender } = renderMitProviders(
      <HandyRahmen>
        <EinsatzSeite titel="Schäden" haupt={<Button type="primary">Schaden erfassen</Button>}>
          x
        </EinsatzSeite>
      </HandyRahmen>,
    );
    expect(platz()).not.toBeEmptyDOMElement();
    rerender(
      <HandyRahmen>
        <EinsatzSeite titel="Schäden" haupt={false}>
          x
        </EinsatzSeite>
      </HandyRahmen>,
    );
    expect(platz()).toBeEmptyDOMElement();
    rerender(
      <HandyRahmen>
        <EinsatzSeite titel="Gefahren">x</EinsatzSeite>
      </HandyRahmen>,
    );
    expect(platz()).toBeEmptyDOMElement();
  });

  it('auch mit dem Fokus auf der Taste unten geht das Kürzel der Seite', async () => {
    const u = userEvent.setup();
    const neueZeile = vi.fn();
    renderMitProviders(
      <CommandPaletteProvider>
        <HandyRahmen>
          <EinsatzSeite
            titel="Schäden"
            haupt={<Button type="primary">Schaden erfassen</Button>}
            neueZeile={neueZeile}
          >
            x
          </EinsatzSeite>
        </HandyRahmen>
      </CommandPaletteProvider>,
    );
    await u.click(within(platz()).getByRole('button', { name: 'Schaden erfassen' }));
    await u.keyboard('{Control>}k{/Control}');
    await u.click(
      await waitFor(() => {
        const o = document.getElementById('cmd-tastatur:neue-zeile');
        expect(o).not.toBeNull();
        return o!;
      }),
    );
    expect(neueZeile).toHaveBeenCalledTimes(1);
  });
});

describe('EinsatzSeite: ein Kopf statt zwei am Handy im neuen Rahmen (nj8658vv)', () => {
  const pfad = (
    <Breadcrumb
      items={[
        { title: <Link to="/einsaetze">Einsätze</Link> },
        { title: <Link to="/einsaetze/7">Starkregen</Link> },
        { title: <Link to="/einsaetze/7/schaeden">Schäden</Link> },
        { title: 'S-002' },
      ]}
    />
  );
  const h1 = () => screen.getByRole('heading', { level: 1 });
  const kopf = () => document.querySelector<HTMLElement>('[data-lfh="seitenkopf"]');
  const zeile = () => document.querySelector<HTMLElement>('.lfh-handykopf__zeile');

  it('auf der ersten Ebene steht der Name nur für Vorlesegeräte da, ohne Ortspfad', () => {
    renderMitProviders(
      <HandyRahmen titel="Schäden">
        <EinsatzSeite titel="Schäden" breadcrumb={pfad} meta="2 Schäden · 1 offen">
          x
        </EinsatzSeite>
      </HandyRahmen>,
    );
    expect(h1()).toHaveTextContent('Schäden');
    expect(h1()).toHaveStyle({ position: 'absolute', width: '1px' });
    expect(kopf()).not.toContainElement(h1());
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(kopf()).toHaveTextContent(/^2 Schäden · 1 offen$/);
  });

  it('hat die Seite nichts für die Zeile, bleibt keine', () => {
    renderMitProviders(
      <HandyRahmen titel="Aufträge/Befehle">
        <EinsatzSeite
          titel="Aufträge/Befehle"
          breadcrumb={pfad}
          haupt={<Button type="primary">Auftrag erteilen</Button>}
        >
          x
        </EinsatzSeite>
      </HandyRahmen>,
    );
    expect(h1()).toBeInTheDocument();
    expect(kopf()).toBeNull();
  });

  it('auf einer Akte stehen Rückweg und Name sichtbar', () => {
    renderMitProviders(
      <HandyRahmen titel="Schäden">
        <EinsatzSeite titel="S-002" breadcrumb={pfad}>
          x
        </EinsatzSeite>
      </HandyRahmen>,
    );
    expect(kopf()).toContainElement(h1());
    expect(h1()).not.toHaveStyle({ position: 'absolute' });
    expect(kopf()!.querySelector('.lfh-ortspfad--rueckweg')).toHaveTextContent('Schäden');
    expect(zeile()).toBeNull();
  });

  it('wechselt die Dichte, bleibt der Kopf ohne eigene Lücken', () => {
    const seite = (margin: number) => (
      <ConfigProvider theme={{ token: { margin, paddingXS: margin / 2 } }}>
        <HandyRahmen titel="Schäden">
          <EinsatzSeite titel="S-002" breadcrumb={pfad}>
            x
          </EinsatzSeite>
        </HandyRahmen>
      </ConfigProvider>
    );
    const { rerender } = renderMitProviders(seite(16));
    rerender(seite(24));
    expect(kopf()!.style.columnGap).toBe('0px');
    expect(kopf()!.style.rowGap).toBe('0px');
  });

  it('Meta, Stand, „Weitere“ und Aktionen teilen sich eine Zeile, die schon vor der Meta dasteht', () => {
    setzeViewportBreite(390);
    const seite = (meta?: string) => (
      <HandyRahmen titel="Tiere">
        <EinsatzSeite
          titel="Tiere"
          meta={meta}
          metaPlatzhalter="0 Tiere"
          dataUpdatedAt={meta ? 1_760_000_000_000 : 0}
          aktionen={<Button>Vermisst melden</Button>}
          weitere={{
            name: 'Weitere Aktionen zu den Tieren',
            eintraege: [{ key: 'druck', label: 'Druckansicht', onWahl: () => {} }],
          }}
        >
          x
        </EinsatzSeite>
      </HandyRahmen>
    );
    const { rerender } = renderMitProviders(seite());
    const vorher = zeile()!;
    expect([...vorher.children].map((k) => k.className || k.getAttribute('data-lfh'))).toEqual([
      'lfh-seitenkopf__meta',
      'lfh-handykopf__teil lfh-handykopf__stand',
      'seitenkopf-aktionen',
    ]);
    expect(vorher.querySelector('[data-lfh="meta-platzhalter"]')).toBeNull();
    rerender(seite('2 Tiere'));
    expect(zeile()).toBe(vorher);
    expect(vorher.children).toHaveLength(3);
    expect(vorher).toHaveTextContent(/^2 TiereStand/);
    expect(
      within(vorher)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Vermisst melden', '']);
  });

  it('ohne den neuen Rahmen bleibt der Kopf, wie er war', () => {
    setzeViewportBreite(390);
    renderMitProviders(
      <EinsatzSeite titel="Schäden" breadcrumb={pfad}>
        x
      </EinsatzSeite>,
    );
    expect(kopf()).toContainElement(h1());
    expect(zeile()).toBeNull();
    expect(document.querySelector('.lfh-ortspfad--rueckweg')).toBeNull();
  });
});
