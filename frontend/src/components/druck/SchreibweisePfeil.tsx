import { Space } from 'antd';
import type { ReactNode } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { einsatzSchreibweiseLabel, type Schreibweise } from '../../anzeige/schreibweise';
import { MenueAusloeser } from '../MenueAusloeser';
import { schreibweiseVarianten } from '../schreibweiseVarianten';

interface Props {
  /** Der Knopf selbst; er wirkt in der Schreibweise des Einsatzes bzw. der gewählten. */
  children: ReactNode;
  /** Wahl im Winkel: dieselbe Aktion in einer festen Schreibweise, bzw. die Wahl der Ansicht. */
  onWahl: (wahl: Schreibweise) => void;
  /** Die Ausgabe im Genitiv; nennt den Winkel („Schreibweise des Drucks“). */
  was: string;
  gesperrt?: boolean;
  /**
   * Druckansicht (`DruckVorschau`): der Winkel wählt, was Vorschau und Papier zeigen, statt sofort
   * zu drucken. Er bietet dann auch die Schreibweise des Einsatzes an und hebt die geltende hervor.
   */
  gewaehlt?: Schreibweise;
}

/**
 * Ein Knopf mit Winkel für die Schreibweise der Zeiten (LLH-2435). An Ort und Stelle („Drucken /
 * als PDF“, „Fernmeldeskizze anfügen“) wirkt der Knopf wie bisher in der Schreibweise des
 * Einsatzes, der Winkel bietet „Taktisch“ und „Datum und Uhrzeit“ — dieselbe Gestalt wie die
 * Spielarten eines Nebenwegs im Seitenkopf. In einer Druckansicht (`gewaehlt`) wählt der Winkel
 * die Schreibweise der Ansicht; so bleibt ihr Kopf einzeilig (Gate 3, `kompakt`).
 */
export default function SchreibweisePfeil({
  children,
  onWahl,
  was,
  gesperrt = false,
  gewaehlt,
}: Props) {
  const { konventionenOhneGeraet } = useAnzeigeKonventionen();
  const varianten = schreibweiseVarianten(was, onWahl);
  const eintraege = varianten.eintraege.map((v) => ({ key: v.key, label: v.label }));
  if (gewaehlt != null) {
    eintraege.unshift({
      key: 'einsatz',
      label: einsatzSchreibweiseLabel(konventionenOhneGeraet.zeitdarstellung),
    });
  }
  return (
    // `data-lfh="geteilter-knopf"`: der Seitenkopf zählt beide Teile als EINE Aktion.
    <span data-lfh="geteilter-knopf" style={{ display: 'inline-flex' }}>
      <Space.Compact>
        {children}
        <MenueAusloeser
          winkel
          eintraege={eintraege}
          zugaenglicherName={varianten.name}
          gesperrt={gesperrt}
          gewaehlt={gewaehlt}
          onWahl={(key) => onWahl(key as Schreibweise)}
        />
      </Space.Compact>
    </span>
  );
}
