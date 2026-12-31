import type { AbrufZustand } from '../../api/abrufZustand';
import { fehlerText } from '../../api/client';
import { Akte, Taste, Zustandszeile } from '../bausteine';
import './Akteninhalt.css';

/** Die Akte eines Dings, das noch lädt, nicht lädt oder nicht zu lesen ist. */
export function AkteOhneDing({
  was,
  zustand,
  fehler,
  onErneut,
}: {
  /** „Auftrag“. */
  was: string;
  zustand: AbrufZustand;
  fehler: unknown;
  onErneut: () => void;
}) {
  return (
    <Akte titel={was} kopf={null} fuss={null}>
      {zustand === 'fehler' ? (
        <div className="ll-akte-fehler">
          <Zustandszeile zustand="nichtGeladen" text={was} />
          <p>{fehlerText(fehler)}</p>
          <Taste onClick={onErneut}>Erneut laden</Taste>
        </div>
      ) : (
        <Zustandszeile zustand={zustand === 'gesperrt' ? 'keineFreigabe' : 'laedt'} text={was} />
      )}
    </Akte>
  );
}
