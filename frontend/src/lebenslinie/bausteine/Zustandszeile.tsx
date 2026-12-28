import { IconSchloss } from '../../icons';
import { Stand } from './Stand';
import './Zustandszeile.css';

type Zustand =
  'laedt' | 'geladen' | 'leer' | 'gefiltertLeer' | 'nichtGeladen' | 'keineFreigabe' | 'alt';

interface ZustandszeileProps {
  zustand: Zustand;
  /** Die Sache, um die es geht: „Fahrzeuge“; bei `alt` der Stand: „Stand 1432“. */
  text: string;
}

/** Das Wort je Zustand. Es steht hier und nicht beim Aufrufer, damit keine Seite sie vermischt. */
const WORT: Record<Zustand, string> = {
  laedt: 'lädt',
  // Nur nach „Noch einmal laden“, wo die Zeile stehen bleibt, damit nichts rückt.
  geladen: 'geladen',
  leer: 'keine',
  gefiltertLeer: 'keine Treffer',
  nichtGeladen: 'nicht geladen',
  keineFreigabe: 'keine Freigabe',
  alt: 'nicht aktuell',
};

const ART: Partial<Record<Zustand, 'fehlt' | 'beachten'>> = {
  nichtGeladen: 'fehlt',
  alt: 'beachten',
};

/** Warum hier nichts oder nicht das Neueste steht (Regel 4). Sitzt an der Stelle der Sache. */
export function Zustandszeile({ zustand, text }: ZustandszeileProps) {
  const art = ART[zustand];
  const wort = WORT[zustand];
  return (
    <p className="ll-zustandszeile" role="status">
      {zustand === 'keineFreigabe' && <IconSchloss />}
      <span>
        {text}: {art ? <Stand art={art}>{wort}</Stand> : wort}
      </span>
    </p>
  );
}
