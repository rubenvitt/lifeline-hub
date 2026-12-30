import type { Page } from '@playwright/test';

/**
 * Berechnete Stile gegen das Verbot farbiger Randbalken und von Großbuchstaben-Etiketten im neuen
 * Einsatzrahmen (`src/lebenslinie/AGENTS.md`, „Kein Balken, keine Großbuchstaben“). Der
 * Quelltext-Wächter (`src/theme/randkante.guard.test.ts`) sieht nur, was dasteht; hier zählt, was
 * der Browser daraus macht: berechnete Breiten, Ganzflächenschatten und schmale Strich-Elemente.
 */
export interface Randbefund {
  art: 'rand' | 'schatten' | 'strich' | 'versal' | 'sperrung' | 'grosswort';
  /** Kurzer Pfad zum Element, damit ein roter Lauf die Stelle nennt. */
  ort: string;
  wert: string;
}

/** Senkrechte Kanten ab dieser Breite sind ein Balken; eine Trennlinie hat 1 px. */
export const BALKEN_AB = 1.5;

/** Großgeschriebene Wörter, die bleiben: das Kennzeichen der Übung. */
const GROSSE_WOERTER = ['ÜBUNG'];

/** Läuft in der Seite: alle sichtbaren Balken und Versalien, samt Portalen und Pseudoelementen. */
export function findeRandbefunde(page: Page): Promise<Randbefund[]> {
  return page.evaluate(
    ([balkenAb, grosseWoerter]) => {
      const befunde: { art: string; ort: string; wert: string }[] = [];
      const name = (el: Element): string => {
        const teil = (e: Element) => {
          const lfh = e.getAttribute('data-lfh');
          const klasse = (e.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)[0];
          return `${e.tagName.toLowerCase()}${lfh ? `[${lfh}]` : klasse ? `.${klasse}` : ''}`;
        };
        const pfad: string[] = [];
        for (let e: Element | null = el; e && pfad.length < 4; e = e.parentElement)
          pfad.unshift(teil(e));
        const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
        return `${pfad.join(' > ')}${text ? ` „${text}“` : ''}`;
      };
      const sichtbareFarbe = (farbe: string): boolean => {
        const zahlen = farbe.match(/[\d.]+/g)?.map(Number) ?? [];
        return farbe !== 'transparent' && (zahlen.length < 4 || zahlen[3]! > 0);
      };
      const breite = (stil: CSSStyleDeclaration, seite: 'Left' | 'Right' | 'Top' | 'Bottom') =>
        stil[`border${seite}Style`] === 'none' || !sichtbareFarbe(stil[`border${seite}Color`])
          ? 0
          : parseFloat(stil[`border${seite}Width`]);

      const pruefe = (el: Element, pseudo?: '::before' | '::after') => {
        const stil = getComputedStyle(el, pseudo);
        if (pseudo && (stil.content === 'none' || stil.content === 'normal')) return;
        if (stil.visibility === 'hidden' || stil.display === 'none') return;
        const melde = (art: string, wert: string) =>
          befunde.push({ art, ort: name(el) + (pseudo ?? ''), wert });

        // Ein Ring ringsum ist kein Balken; ein Pfeil aus Rändern hat keine Fläche.
        const [links, rechts] = [breite(stil, 'Left'), breite(stil, 'Right')];
        const waagerecht = Math.max(breite(stil, 'Top'), breite(stil, 'Bottom'));
        const flaeche = pseudo ? parseFloat(stil.height) || 0 : el.clientHeight;
        if (Math.max(links, rechts) >= balkenAb && links !== rechts && flaeche > 4)
          if (waagerecht < Math.max(links, rechts)) melde('rand', `${links}/${rechts}px`);

        // „farbe x y unschärfe streuung inset“, je Lage; Kommas in rgb() trennen keine Lagen. Mit
        // Unschärfe ist es ein Verlauf (Schnittkante einer rollenden Tabelle), kein Balken.
        if (stil.boxShadow !== 'none')
          for (const lage of stil.boxShadow.split(/,(?![^(]*\))/)) {
            const farbe = /(?:rgba?|color|oklch|oklab)\([^)]*\)/.exec(lage)?.[0] ?? '';
            const [x = 0, y = 0, unschaerfe = 0] = (
              lage.replace(farbe, '').match(/-?[\d.]+px/g) ?? []
            ).map(parseFloat);
            if (lage.includes('inset') && Math.abs(x) >= balkenAb && y === 0 && !unschaerfe)
              if (sichtbareFarbe(farbe)) melde('schatten', lage.trim());
          }

        // Der Balken als eigenes Element: schmal, hoch, farbig gefüllt.
        const [b, h] = pseudo
          ? [parseFloat(stil.width), parseFloat(stil.height)]
          : [el.getBoundingClientRect().width, el.getBoundingClientRect().height];
        if (b >= balkenAb && b <= 8 && h >= 14 && h > 2.5 * b && !(el instanceof SVGElement))
          if (sichtbareFarbe(stil.backgroundColor))
            melde('strich', `${b}×${h}px ${stil.backgroundColor}`);

        const eigenerText = [...el.childNodes]
          .filter((k) => k.nodeType === Node.TEXT_NODE)
          .map((k) => k.textContent ?? '')
          .join(' ');
        if (!pseudo && /\p{L}/u.test(eigenerText) && !el.closest('[data-lfh^="uebung-"]')) {
          // Ab fünf Buchstaben ist es keine Abkürzung mehr; gemeint sind Wörter im Quelltext.
          for (const wort of eigenerText.match(/(?<!\p{L})\p{Lu}{5,}(?!\p{L})/gu) ?? [])
            if (!grosseWoerter.includes(wort)) melde('grosswort', wort);
          if (stil.textTransform === 'uppercase') melde('versal', stil.textTransform);
          const sperrung = parseFloat(stil.letterSpacing) || 0;
          if (sperrung > 0.03 * parseFloat(stil.fontSize)) melde('sperrung', stil.letterSpacing);
        }
      };

      for (const el of document.querySelectorAll('body *')) {
        const kasten = el.getBoundingClientRect();
        if (kasten.width === 0 || kasten.height === 0) continue;
        if (!el.checkVisibility({ visibilityProperty: true })) continue;
        pruefe(el);
        pruefe(el, '::before');
        pruefe(el, '::after');
      }
      return befunde;
    },
    [BALKEN_AB, GROSSE_WOERTER] as const,
  ) as Promise<Randbefund[]>;
}
