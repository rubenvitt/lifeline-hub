import { Taste, Verweis } from '../bausteine';
import type { Vorbehalt } from './useRueckwege';

interface VorbehaltZeileProps {
  vorbehalt: Vorbehalt | undefined;
  /** Seine Tasten gehen gerade nicht zu treffen, darum steht nur der Text da. */
  isNurText?: boolean;
  onZu: () => void;
  /** Die Taste geht mit dem Hinweis: Setzt den Fokus neu. */
  onVerlust: () => void;
}

/** Was nach einem Zurücknehmen offenblieb. Steht, bis es jemand schließt. */
export function VorbehaltZeile({
  vorbehalt,
  isNurText = false,
  onZu,
  onVerlust,
}: VorbehaltZeileProps) {
  if (!vorbehalt) return null;
  return (
    <div className="ll-rueckweg">
      <span>{vorbehalt.text}</span>
      {!isNurText && vorbehalt.etb && <Verweis ziel={vorbehalt.etb}>Zum Einsatztagebuch</Verweis>}
      {!isNurText && (
        <Taste
          onClick={() => {
            onVerlust();
            onZu();
          }}
        >
          Hinweis schließen
        </Taste>
      )}
    </div>
  );
}
