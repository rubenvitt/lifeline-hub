import type { Page } from '@playwright/test';

/**
 * Misst „Ruhige Gestalt“ (`src/lebenslinie/AGENTS.md`): sichtbare Mittelpunkte zwischen Angaben,
 * umrandete Flächen in umrandeten Flächen und einzeln stehende Zahlen über der Lesegröße. Bedienelemente,
 * Tabellenzellen und Etiketten (`Status`, `Marke`) sind kein Kasten.
 */
export interface Gestaltbefund {
  art: 'mittelpunkt' | 'kasten' | 'riesenzahl';
  /** Kurzer Pfad zum Element, damit ein roter Lauf die Stelle nennt. */
  ort: string;
  wert: string;
}

/** Ein Kartentitel misst 15 px, die Zahl steht höchstens eine Stufe darüber. */
const ZAHL_MAX = 18;

/** `ausgenommen`: Stellen, die noch nicht umgestellt sind oder eine Zeichnung tragen (Selektoren). */
export function findeGestaltbefunde(
  page: Page,
  ausgenommen: readonly string[] = [],
): Promise<Gestaltbefund[]> {
  return page.evaluate(
    ({ ausnahme, zahlMax }) => {
      const befunde: { art: string; ort: string; wert: string }[] = [];
      const teil = (e: Element) => {
        const lfh = e.getAttribute('data-lfh');
        const klasse = (e.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)[0];
        return `${e.tagName.toLowerCase()}${lfh ? `[${lfh}]` : klasse ? `.${klasse}` : ''}`;
      };
      const name = (el: Element): string => {
        const pfad: string[] = [];
        for (let e: Element | null = el; e && pfad.length < 6; e = e.parentElement)
          pfad.unshift(teil(e));
        return pfad.join(' > ');
      };
      const farbig = (farbe: string): boolean => {
        const zahlen = farbe.match(/[\d.]+/g)?.map(Number) ?? [];
        return farbe !== 'transparent' && (zahlen.length < 4 || zahlen[3]! > 0);
      };
      const SEITEN = ['Top', 'Right', 'Bottom', 'Left'] as const;
      const umrandet = (el: Element): boolean => {
        const s = getComputedStyle(el);
        if (
          SEITEN.every(
            (n) =>
              s[`border${n}Style`] !== 'none' &&
              parseFloat(s[`border${n}Width`]) >= 0.5 &&
              farbig(s[`border${n}Color`]),
          )
        )
          return true;
        return (
          s.outlineStyle === 'solid' && parseFloat(s.outlineWidth) >= 0.5 && farbig(s.outlineColor)
        );
      };
      // Auch mit Vorzeichen, Einheit am Wert oder Dauer: „≈ 96“, „3,12“, „5 h 01 min“.
      const isZahl = (text: string) =>
        /^\s*[≈~+−-]?\s*\d[\d.,:/]*(\s*(h|min|m|cm|EP|%))?(\s*\d+\s*min)?\s*$/.test(text);
      const BEDIENUNG =
        'button, a, input, textarea, select, label, td, th, svg, [role=button], [role=radio], [role=tab], [role=combobox], .ant-select, .ant-select-selector, .ant-input-affix-wrapper, .ant-picker, .ant-input-number, .ant-btn, .ant-segmented, .ant-checkbox, .ant-tag, .ant-switch, [data-lfh="status"], [data-lfh="marke"]';
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width < 3 || r.height < 3) continue;
        if (!el.checkVisibility({ visibilityProperty: true })) continue;
        if (el.closest('[data-lfh-bisherig]')) continue;
        if (ausnahme && el.closest(ausnahme)) continue;
        const text = [...el.childNodes]
          .filter((k) => k.nodeType === Node.TEXT_NODE)
          .map((k) => k.textContent ?? '')
          .join('');
        if (text.includes('·') && parseFloat(getComputedStyle(el).fontSize) > 0)
          befunde.push({
            art: 'mittelpunkt',
            ort: name(el),
            wert: (el.parentElement?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 90),
          });
        const groesse = parseFloat(getComputedStyle(el).fontSize);
        if (isZahl(text) && groesse > zahlMax && !el.closest(BEDIENUNG))
          befunde.push({
            art: 'riesenzahl',
            ort: name(el),
            wert: `${text.trim()} in ${groesse} px`,
          });
        if (umrandet(el) && !el.closest(BEDIENUNG) && r.height > 24) {
          let e = el.parentElement;
          while (e && e !== document.body && !umrandet(e)) e = e.parentElement;
          if (e && e !== document.body && !e.closest(BEDIENUNG))
            befunde.push({
              art: 'kasten',
              ort: `${teil(e)} >> ${name(el)}`,
              wert: (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60),
            });
        }
      }
      return befunde;
    },
    { ausnahme: ausgenommen.join(', '), zahlMax: ZAHL_MAX },
  ) as Promise<Gestaltbefund[]>;
}
