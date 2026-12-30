import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { screen } from '@testing-library/react';
import { Input } from 'antd';
import { describe, expect, it } from 'vitest';
import { stilBisher, stilNeu } from '../../test/randkante';
import { renderMitProviders } from '../../test/utils';
import { dichten, farbenHell, schrift } from '../../theme/tokens';
import Schnellerfassungszeile, {
  schnellerfassungStil,
  zellenStile,
} from './Schnellerfassungszeile';

describe('Schnellerfassungszeile', () => {
  it('ist nur Hülle: kein eigenes Formular, das Feld des Aufrufers steht darin', () => {
    const { container } = renderMitProviders(
      <Schnellerfassungszeile
        praefix="/anordnung"
        hinweis="↵ eintragen"
        hinweiszeile="/meldung · /lage"
      >
        <Input aria-label="Eintrag" />
      </Schnellerfassungszeile>,
    );
    // Ein <form> hier wäre ein verschachteltes Formular im Formular des Konsumenten.
    expect(container.querySelector('form')).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Eintrag' })).toBeInTheDocument();
    expect(screen.getByText('/anordnung')).toHaveStyle({ color: farbenHell.bedien });
    expect(screen.getByText('↵ eintragen')).toBeInTheDocument();
    expect(screen.getByText('/meldung · /lage')).toBeInTheDocument();
  });

  it('Rahmen bedien, Grund flaeche2, Höhe mindestens 40 und nie unter der Staffel', () => {
    const stil = (s: keyof typeof dichten) =>
      schnellerfassungStil(farbenHell, { controlHeight: dichten[s].zeilenhoehe });
    expect(stil('kompakt')).toMatchObject({
      border: `1px solid ${farbenHell.bedien}`,
      background: farbenHell.flaeche2,
      minHeight: 40,
    });
    expect(stil('komfortabel').minHeight).toBe(50);
    expect(stil('handschuh').minHeight).toBe(74);
  });

  it('ein Befehl als Präfix bleibt Mono und Kennung, ein Wort steht in der Textschrift (LLH-2084)', () => {
    renderMitProviders(
      <>
        <Schnellerfassungszeile praefix="/person">
          <Input aria-label="Person" />
        </Schnellerfassungszeile>
        <Schnellerfassungszeile praefix="Notiz">
          <Input aria-label="Notiz" />
        </Schnellerfassungszeile>
      </>,
    );
    const befehl = screen.getByText('/person');
    expect(befehl).toHaveAttribute('data-schrift', 'kennung');
    expect(befehl).toHaveStyle({ fontFamily: schrift.zahl });
    const wort = screen.getByText('Notiz');
    expect(wort).not.toHaveAttribute('data-schrift');
    expect(wort).toHaveStyle({ fontFamily: schrift.text, fontSize: '14px' });
  });

  it('ohne Präfix keine Präfix-Zelle', () => {
    const { container } = renderMitProviders(
      <Schnellerfassungszeile>
        <Input aria-label="Eintrag" />
      </Schnellerfassungszeile>,
    );
    expect(container.querySelector('[data-lfh="schnellerfassung-praefix"]')).toBeNull();
  });

  /**
   * LFH-373, opt-in `gestapelt`: auf schmalem Schirm steht das Feld auf eigener, voller Zeile,
   * Präfix und Hinweis folgen darunter. Ohne die Eigenschaft bleibt die Zeile einzeilig — die
   * Personenseite nutzt dieselbe Hülle.
   */
  it('gestapelt: Feld zuerst und volle Breite, Hinweis rechts in der zweiten Zeile', () => {
    const t = { controlHeight: 30, paddingSM: 12 };
    const zeile = schnellerfassungStil(farbenHell, t, true);
    const z = zellenStile(farbenHell, t, true);
    expect(zeile.flexWrap).toBe('wrap');
    expect(z.feld).toMatchObject({ flex: '1 1 100%' });
    // Kein CSS-`order`: die sichtbare Folge kommt aus dem DOM, sonst wichen Tab- und Lesefolge von
    // ihr ab.
    expect(z.feld.order).toBeUndefined();
    expect(z.hinweis.marginInlineStart).toBe('auto');
    expect(z.praefix.borderInlineEnd).toBeUndefined();
  });

  it('ungestapelt: unverändert eine Zeile mit Trennlinie hinter dem Präfix', () => {
    const t = { controlHeight: 30, paddingSM: 12 };
    const zeile = schnellerfassungStil(farbenHell, t);
    const z = zellenStile(farbenHell, t, false);
    expect(zeile.flexWrap).toBeUndefined();
    expect(z.feld).toMatchObject({ flex: '1 1 auto' });
    expect(z.feld.order).toBeUndefined();
    expect(z.praefix.borderInlineEnd).toBe(`1px solid ${farbenHell.linie}`);
  });

  it('gestapelt: das Feld steht im DOM VOR Präfix und Hinweis — Tab- und Lesefolge = Sichtfolge', () => {
    const { container } = renderMitProviders(
      <Schnellerfassungszeile gestapelt praefix="/meldung" hinweis="Erfassen">
        <Input aria-label="Eintrag" />
      </Schnellerfassungszeile>,
    );
    const zeile = container.querySelector('.lfh-schnellerfassung')!;
    const kinder = Array.from(zeile.children);
    expect(kinder[0].classList.contains('lfh-schnellerfassung__feld')).toBe(true);
    expect(kinder[1].getAttribute('data-lfh')).toBe('schnellerfassung-praefix');
  });

  /**
   * LFH-955 (design.md D2): ungestapelt blieb das Kind der Feldzelle auf seiner Inhaltsbreite —
   * im ETB rund 160 px bei 870 px Zeile. Das Strecken ist ein Opt-in, keine Regel der Hülle:
   * eine Zelle mit mehreren Feldern nebeneinander bekäme sonst gestreckte Kinder.
   */
  it('feldFuellt: nur dann trägt die Feldzelle die Klasse, die ihr Kind streckt', () => {
    const { unmount } = renderMitProviders(
      <Schnellerfassungszeile feldFuellt>
        <Input aria-label="Feld" />
      </Schnellerfassungszeile>,
    );
    const zelle = () => screen.getByLabelText('Feld').closest('.lfh-schnellerfassung__feld');
    expect(zelle()).toHaveClass('lfh-schnellerfassung__feld--fuellt');
    unmount();
    renderMitProviders(
      <Schnellerfassungszeile>
        <Input aria-label="Feld" />
      </Schnellerfassungszeile>,
    );
    expect(zelle()).not.toHaveClass('lfh-schnellerfassung__feld--fuellt');
  });

  it('feldFuellt: die Regel in sprache.css streckt das direkte Kind', () => {
    const css = readFileSync(join(process.cwd(), 'src/theme/sprache.css'), 'utf8');
    const regel = css.match(/([^{}]*)\{\s*flex: 1 1 auto;\s*min-width: 0;\s*\}/);
    expect(regel?.[1]).toContain('.lfh-schnellerfassung__feld--fuellt > *');
  });
  /**
   * LFH-978 (U70): die rahmenlose Feldregel gilt dem EINEN Feld (ETB). Im Informationstelefon
   * stehen Anliegen, Notiz, Haken und Knopf nebeneinander; das Select behielt seinen Rahmen, die
   * Notiz verlor ihn und las sich am Handy wie eine Beschriftung.
   */
  it('felderUmrandet: nur dann trägt die Feldzelle die Klasse, die den Rahmen lässt', () => {
    const { unmount } = renderMitProviders(
      <Schnellerfassungszeile felderUmrandet>
        <Input aria-label="Feld" />
      </Schnellerfassungszeile>,
    );
    const zelle = () => screen.getByLabelText('Feld').closest('.lfh-schnellerfassung__feld');
    expect(zelle()).toHaveClass('lfh-schnellerfassung__feld--umrandet');
    unmount();
    renderMitProviders(
      <Schnellerfassungszeile>
        <Input aria-label="Feld" />
      </Schnellerfassungszeile>,
    );
    expect(zelle()).not.toHaveClass('lfh-schnellerfassung__feld--umrandet');
  });

  it('felderUmrandet: die rahmenlose Regel in sprache.css nimmt die Klasse aus', () => {
    const css = readFileSync(join(process.cwd(), 'src/theme/sprache.css'), 'utf8');
    const regel = css.match(/([^{}]*)\{\s*border-color: transparent;\s*background: transparent;/);
    const selektoren = regel![1]
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split(',')
      .map((t) => t.trim());
    expect(selektoren.length).toBeGreaterThan(0);
    for (const sel of selektoren) {
      expect(sel).toContain(
        '.lfh-schnellerfassung__feld:not(.lfh-schnellerfassung__feld--umrandet)',
      );
    }
  });

  it('rahmenFarbe: der ganze Rahmen in der Typfarbe, vorn 2 px, nur auf Wunsch (LLH-1112)', () => {
    const { unmount } = renderMitProviders(
      <Schnellerfassungszeile rahmenFarbe="#d46b08">
        <Input aria-label="Feld" />
      </Schnellerfassungszeile>,
    );
    const zeile = () => document.querySelector<HTMLElement>('.lfh-schnellerfassung')!;
    expect(zeile().style.borderTop).toBe('1px solid rgb(212, 107, 8)');
    expect(zeile().style.borderBottom).toBe('1px solid rgb(212, 107, 8)');
    expect(stilBisher(zeile(), 'borderInlineStart')).toBe('2px solid #d46b08');
    expect(stilNeu(zeile(), 'borderInlineStart')).toBe('1px solid #d46b08');
    expect(zeile().style.getPropertyValue('--lfh-schnellerfassung-rahmen')).toBe('#d46b08');
    expect(zeile()).toHaveAttribute('data-rahmen-farbe', 'true');
    unmount();
    renderMitProviders(
      <Schnellerfassungszeile>
        <Input aria-label="Feld" />
      </Schnellerfassungszeile>,
    );
    expect(zeile().style.borderInlineStart).toBe('');
    expect(zeile().style.getPropertyValue('--lfh-schnellerfassung-rahmen')).toBe('');
    expect(zeile()).not.toHaveAttribute('data-rahmen-farbe');
  });

  it('rahmenFarbe: der Fokusring folgt der Typfarbe (sprache.css)', () => {
    const css = readFileSync(join(process.cwd(), 'src/theme/sprache.css'), 'utf8');
    expect(css).toMatch(
      /\.lfh-schnellerfassung\[data-rahmen-farbe\]:focus-within\s*\{\s*outline-color:\s*var\(--lfh-schnellerfassung-rahmen\);/,
    );
  });
});
