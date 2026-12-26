import type { ReactNode, Ref } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import './Taste.css';

interface AufklapperProps {
  ref?: Ref<HTMLButtonElement>;
  offen: boolean;
  /** `id` der Fläche, die er auf- und zuklappt. */
  flaeche: string;
  onUmschalten: () => void;
  children: ReactNode;
}

/** Taste, die eine Fläche zeigt: „2 weitere“, „Alle Fragen“, „Umstände“. Ein Doppelklick schaltet einmal. */
export function Aufklapper({ ref, offen, flaeche, onUmschalten, children }: AufklapperProps) {
  const riegel = useBestaetigungsRiegel();
  return (
    <button
      ref={ref}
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
