import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import { Akte, Taste, Zustandszeile } from '../bausteine';
import './Akteninhalt.css';

interface OhneDingProps {
  /** „Auftrag“. */
  was: string;
  zustand: AbrufZustand;
  fehler: unknown;
  onErneut: () => void;
}

/** An der Stelle dessen, was noch lädt, nicht lädt oder nicht zu lesen ist. */
export function OhneDing({ was, zustand, fehler, onErneut }: OhneDingProps) {
  if (zustand !== 'fehler')
    return (
      <Zustandszeile zustand={zustand === 'gesperrt' ? 'keineFreigabe' : 'laedt'} text={was} />
    );
  return (
    <div className="ll-akte-fehler">
      <Zustandszeile zustand="nichtGeladen" text={was} />
      <p>{fehlerText(fehler)}</p>
      <Taste onClick={onErneut}>Erneut laden</Taste>
    </div>
  );
}

/** Die Akte eines solchen Dings. */
export function AkteOhneDing(props: OhneDingProps) {
  return (
    <Akte titel={props.was} kopf={null} fuss={null}>
      <OhneDing {...props} />
    </Akte>
  );
}
