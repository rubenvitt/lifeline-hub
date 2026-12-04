import { Segmentleiste, type SegmentOption } from '../components/instrument';
import { useAnzeigeKonventionen } from './AnzeigeKonventionenContext';
import { DARSTELLUNG_NAME, einsatzSchreibweiseLabel, type Schreibweise } from './schreibweise';

interface Props {
  wert: Schreibweise;
  onWechsel: (wert: Schreibweise) => void;
  /** Zugänglicher Name; Vorgabe „Schreibweise der Zeiten“. */
  beschriftung?: string;
  className?: string;
  id?: string;
}

/**
 * Baustein „Schreibweise“ (LLH-2435): Einsatz · Taktisch · Datum und Uhrzeit. Die erste Option
 * nennt, was der Einsatz vorgibt; die Wahl am Gerät kommt hier nie vor. Für Druckansichten,
 * Bild-Anlagen, Exporte und den Ausgang.
 */
export default function SchreibweiseWahl({
  wert,
  onWechsel,
  beschriftung = 'Schreibweise der Zeiten',
  className,
  id,
}: Props) {
  const { konventionenOhneGeraet } = useAnzeigeKonventionen();
  const optionen: readonly SegmentOption<Schreibweise>[] = [
    { wert: 'einsatz', label: einsatzSchreibweiseLabel(konventionenOhneGeraet.zeitdarstellung) },
    { wert: 'taktisch', label: DARSTELLUNG_NAME.taktisch },
    { wert: 'datum_uhrzeit', label: DARSTELLUNG_NAME.datum_uhrzeit },
  ];
  return (
    <Segmentleiste<Schreibweise>
      beschriftung={beschriftung}
      optionen={optionen}
      wert={wert}
      onWechsel={onWechsel}
      className={className}
      id={id}
    />
  );
}
