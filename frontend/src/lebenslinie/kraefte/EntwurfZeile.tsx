import dayjs from 'dayjs';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import { zeitMitTagwort } from '../../anzeige/zeitDarstellung';
import { Taste } from '../bausteine';

interface EntwurfZeileProps {
  /** Fehlt er, stand beim Öffnen noch nichts da, und es gibt nichts zu sagen. */
  seit: number | undefined;
  laeuft: boolean;
  onVerwerfen: () => void;
}

/** Zuoberst in einem Formular, das mit einem früheren Entwurf aufging: seit wann, und der Weg zu einem leeren. */
export function EntwurfZeile({ seit, laeuft, onVerwerfen }: EntwurfZeileProps) {
  const { konventionen } = useAnzeigeKonventionen();
  if (seit === undefined) return null;
  return (
    <div className="ll-kraefte-zeile">
      <p className="ll-akte-satz">Angefangen {zeitMitTagwort(dayjs(seit), konventionen)}</p>
      <Taste laeuft={laeuft} onClick={onVerwerfen}>
        Verwerfen
      </Taste>
    </div>
  );
}
