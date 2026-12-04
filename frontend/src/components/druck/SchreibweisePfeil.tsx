import { Button, Dropdown, Space } from 'antd';
import type { ReactNode } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import type { Schreibweise } from '../../anzeige/schreibweise';
import { IconChevronRunter } from '../../icons';
import { druckVarianten } from './druckVarianten';

interface Props {
  /** Der Knopf selbst; er wirkt in der Schreibweise des Einsatzes. */
  children: ReactNode;
  /** Wahl im Pfeil: dieselbe Aktion in einer Schreibweise. */
  onWahl: (wahl: Schreibweise) => void;
  /** Zugänglicher Name des Pfeils („Schreibweise des Drucks wählen“). */
  name: string;
  gesperrt?: boolean;
  typ?: 'primary' | 'default';
}

/**
 * Ein Knopf mit Pfeil für die Schreibweise der Zeiten (LLH-2435), wo ein Ergebnis nach außen geht
 * und keine eigene Seite hat: „Drucken / als PDF“ an Ort und Stelle, „Fernmeldeskizze anfügen“. Der
 * Knopf wirkt wie bisher in der Schreibweise des Einsatzes, der Pfeil bietet alle drei. Gestalt wie
 * `NeuerLagevortragKnopf` (kein `MenueAusloeser`, das ist der Dreipunkt für Datensatz-Aktionen).
 */
export default function SchreibweisePfeil({
  children,
  onWahl,
  name,
  gesperrt = false,
  typ = 'default',
}: Props) {
  const { konventionenOhneGeraet } = useAnzeigeKonventionen();
  const varianten = druckVarianten(konventionenOhneGeraet.zeitdarstellung, onWahl);
  return (
    // `data-lfh="geteilter-knopf"`: der Seitenkopf zählt beide Teile als EINE Aktion.
    <span data-lfh="geteilter-knopf" style={{ display: 'inline-flex' }}>
      <Space.Compact>
        {children}
        <Dropdown
          trigger={['click']}
          // Ohne `autoFocus` bleibt der Fokus am Pfeil, die Pfeiltasten heben im Menü nichts hervor.
          autoFocus
          disabled={gesperrt}
          menu={{
            items: varianten.map((v) => ({ key: v.key, label: v.label })),
            onClick: ({ key }) => varianten.find((v) => v.key === key)?.onWahl(),
          }}
        >
          <Button
            type={typ}
            disabled={gesperrt}
            aria-label={name}
            icon={
              <span aria-hidden="true" style={{ display: 'inline-flex' }}>
                <IconChevronRunter />
              </span>
            }
          />
        </Dropdown>
      </Space.Compact>
    </span>
  );
}
