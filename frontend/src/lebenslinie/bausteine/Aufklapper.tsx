import type { ReactNode } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import './Taste.css';

interface AufklapperProps {
  offen: boolean;
  /** `id` der Fläche, die er auf- und zuklappt. */
  flaeche: string;
  onUmschalten: () => void;
  children: ReactNode;
}

/** Taste „2 weitere“ oder „Alle Fragen“ innerhalb eines Bausteins; ein Doppelklick schaltet einmal. */
export function Aufklapper({ offen, flaeche, onUmschalten, children }: AufklapperProps) {
  const riegel = useBestaetigungsRiegel();
  return (
    <button
      type="button"
      className="ll-taste"
      aria-expanded={offen}
      aria-controls={flaeche}
      onClick={() => {
        if (riegel.gesperrt()) return;
        riegel.angefragt();
        onUmschalten();
      }}
    >
      {children}
    </button>
  );
}
