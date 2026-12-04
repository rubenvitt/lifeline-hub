import { Space } from 'antd';
import type { ReactNode } from 'react';
import type { Schreibweise } from '../../anzeige/schreibweise';
import { MenueAusloeser } from '../MenueAusloeser';
import { schreibweiseVarianten } from '../schreibweiseVarianten';

interface Props {
  /** Der Knopf selbst; er wirkt in der Schreibweise des Einsatzes. */
  children: ReactNode;
  /** Wahl im Winkel: dieselbe Aktion in einer festen Schreibweise. */
  onWahl: (wahl: Schreibweise) => void;
  /** Etikett des Knopfs; nennt den Winkel („Drucken / als PDF: Schreibweise“). */
  weg: string;
  gesperrt?: boolean;
}

/**
 * Ein Knopf mit Winkel für die Schreibweise der Zeiten (LLH-2435), wo ein Ergebnis nach außen geht
 * und keine eigene Seite hat: „Drucken / als PDF“ an Ort und Stelle, „Fernmeldeskizze anfügen“.
 * Der Knopf wirkt wie bisher in der Schreibweise des Einsatzes, der Winkel bietet „Taktisch“ und
 * „Datum und Uhrzeit“ — dieselbe Gestalt wie die Spielarten eines Nebenwegs im Seitenkopf.
 */
export default function SchreibweisePfeil({ children, onWahl, weg, gesperrt = false }: Props) {
  const varianten = schreibweiseVarianten(weg, onWahl);
  return (
    // `data-lfh="geteilter-knopf"`: der Seitenkopf zählt beide Teile als EINE Aktion.
    <span data-lfh="geteilter-knopf" style={{ display: 'inline-flex' }}>
      <Space.Compact>
        {children}
        <MenueAusloeser
          winkel
          eintraege={varianten.eintraege.map((v) => ({ key: v.key, label: v.label }))}
          zugaenglicherName={varianten.name}
          gesperrt={gesperrt}
          onWahl={(key) => varianten.eintraege.find((v) => v.key === key)?.onWahl()}
        />
      </Space.Compact>
    </span>
  );
}
