import { Button } from 'antd';
import type { Ref } from 'react';

/**
 * Wortlaut des Filterknopfs: „Filter“ ohne Wahl, sonst „Filter (n)“ — wie im ETB (LFH-955). Rein.
 */
export function filterKnopfText(zahl: number): string {
  return zahl > 0 ? `Filter (${zahl})` : 'Filter';
}

/**
 * Der Knopf „Filter (n)“ im Seitenkopf am Handschirm (LLH-1786, Change
 * `z137bgm5-seitenkopf-einzeilig` D5, Spec `einsatztauglichkeit-layout`, „Filter und Ansichtswahl
 * am Handschirm hinter einem Knopf“): Ansichtswahl und Filter einer Liste stehen unter `md` erst
 * nach dem Antippen unter dem Seitenkopf, damit die erste Zeile oben im Fenster steht. `zahl`
 * zählt die Wahlen abseits der Vorgabe, auch die verborgenen der `Datensicht` (`onFilterZahl`).
 * Ab `md` rendert die Seite den Knopf nicht, die Wahl steht dort sichtbar.
 */
export default function FilterKnopf({
  offen,
  onWechsel,
  zahl,
  steuert,
  ref,
}: {
  offen: boolean;
  onWechsel: (offen: boolean) => void;
  zahl: number;
  /** `id` der Wahlfläche, die der Knopf auf- und zuklappt (`aria-controls`). */
  steuert: string;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    // `aria-controls` nur offen: zu steht die Wahlfläche nicht im Baum.
    <Button
      ref={ref}
      aria-expanded={offen}
      aria-controls={offen ? steuert : undefined}
      onClick={() => onWechsel(!offen)}
    >
      {filterKnopfText(zahl)}
    </Button>
  );
}
