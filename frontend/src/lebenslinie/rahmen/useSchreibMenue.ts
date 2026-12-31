import { useState } from 'react';
import type { EtbBaustein, EtbTyp } from '../../api/types';
import {
  filterAtEintraege,
  filterSlashEintraege,
  findTrigger,
  type MetaFeld,
  type SlashEintrag,
} from '../../etb/schnellerfassungModell';

/** Der getippte Auslöser im Text, von `start` bis `end`. */
export interface Ausloeser {
  start: number;
  end: number;
}

export interface MenueGruppe {
  name: string;
  punkte: (SlashEintrag & { nr: number })[];
}

/**
 * Das Menü von „/“ und „@“ im Text: dieselben Treffer und Tasten wie im ETB (`etb/SlashMenu.tsx`).
 * Bei offener Liste gehören Pfeile, Enter und Esc ihr; Enter sendet dann nie.
 */
export function useSchreibMenue({
  inhalt,
  typ,
  typen,
  isNurSlash,
  bausteine,
  gesetzteFelder,
  namen,
  onWahl,
}: {
  inhalt: string;
  typ: EtbTyp;
  typen: readonly EtbTyp[];
  /** Eine Berichtigung bietet „@“ nicht an: Von und An stehen schon da. */
  isNurSlash: boolean;
  bausteine: readonly EtbBaustein[];
  gesetzteFelder: MetaFeld[];
  /** Funkrufnamen für „@“. */
  namen: readonly string[];
  onWahl: (punkt: SlashEintrag, ausloeser: Ausloeser) => void;
}) {
  const [stand, setStand] = useState<{
    trigger: ReturnType<typeof findTrigger>;
    text: string;
  } | null>(null);
  const [aktiv, setAktiv] = useState(0);
  // Ändert den Text etwas anderes als das Tippen, gilt der Auslöser nicht mehr.
  const trigger = stand && stand.text === inhalt ? stand.trigger : null;

  const gruppen: MenueGruppe[] = [];
  let zahl = 0;
  const add = (name: string, punkte: readonly SlashEintrag[]) => {
    if (punkte.length > 0)
      gruppen.push({ name, punkte: punkte.map((p) => ({ ...p, nr: zahl++ })) });
  };
  if (trigger?.modus === 'at') add('Einheit', filterAtEintraege(trigger.filter, namen, typ));
  else if (trigger) {
    const treffer = filterSlashEintraege(trigger.filter, [...bausteine], gesetzteFelder, {
      typen: trigger.isAmZeilenanfang,
      erlaubteTypen: typen,
    });
    add('Art', treffer.typen);
    add('Felder', treffer.felder);
    add('Textbausteine', treffer.bausteine);
  }
  const punkte = gruppen.flatMap((g) => g.punkte);
  const close = () => setStand(null);
  const choose = (punkt: SlashEintrag) => {
    if (!trigger) return;
    close();
    onWahl(punkt, { start: trigger.start, end: trigger.start + 1 + trigger.filter.length });
  };

  return {
    isOffen: trigger !== null,
    gruppen,
    aktiv,
    close,
    choose,
    /** Nach jedem Tippen: der Text und wo der Cursor steht. */
    update: (text: string, caret: number) => {
      const neu = findTrigger(text, caret, { isNurSlash });
      setStand(neu.aktiv ? { trigger: neu, text } : null);
      setAktiv(0);
    },
    /** `true`, wenn die Taste der Liste galt. */
    handleKey: (key: string): boolean => {
      if (!trigger) return false;
      if (key === 'Escape') close();
      else if (key === 'Enter') {
        // Ohne Treffer schließt Enter nur, sonst ginge der Eintrag aus Versehen hinaus.
        if (punkte.length === 0) close();
        else choose(punkte[aktiv]);
      } else if (punkte.length > 0 && key === 'ArrowDown') setAktiv((aktiv + 1) % punkte.length);
      else if (punkte.length > 0 && key === 'ArrowUp')
        setAktiv((aktiv - 1 + punkte.length) % punkte.length);
      else return false;
      return true;
    },
  };
}
