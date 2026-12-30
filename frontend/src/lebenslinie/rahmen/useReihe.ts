import { useState, type FocusEvent, type KeyboardEvent } from 'react';
import { focusTarget } from '../bausteine/focusTarget';

/**
 * Eine waagerechte Reihe mit einem Halt für Tab: Pfeil links und rechts, Pos1 und Ende gehen darin
 * weiter. Der Halt ist der aktuelle Eintrag, bis der Fokus in der Reihe wandert. Er liegt nie hinter
 * dem Ende, auch wenn die Reihe unter dem Fokus kürzer wird: Sonst käme Tab nicht mehr hinein.
 */
export function useReihe(aktuell: number, laenge: number) {
  const [fokus, setFokus] = useState<number | null>(null);
  const halt = Math.max(Math.min(fokus ?? aktuell, laenge - 1), 0);
  return {
    reihe: {
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (e.altKey || e.ctrlKey || e.metaKey || /^Arrow(Up|Down)$/.test(e.key)) return;
        const glieder = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-glied]')];
        const ziel = focusTarget(e.key, halt, glieder.length, { quer: true });
        if (ziel === undefined) return;
        e.preventDefault();
        glieder[ziel]?.focus();
      },
      onBlur: (e: FocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFokus(null);
      },
    },
    glied: (i: number) => ({
      'data-glied': '',
      tabIndex: i === halt ? 0 : -1,
      onFocus: () => setFokus(i),
    }),
  };
}
