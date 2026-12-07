import type { EtbOrdnung } from '../api/etb';
import { Segmentleiste, type SegmentOption } from '../components/instrument';
import { setzeEtbOrdnung, useEtbOrdnung } from './ordnungStore';

/**
 * Umschalter der Ordnung der ETB-Zeitachse (LLH-2289): „Nr.“ ordnet nach laufender Nummer (die
 * Vorgabe), „Zeit“ nach Ereigniszeit. Eine Segmentleiste, die die Wahl dieses Geräts selbst liest
 * und setzt (`etb/ordnungStore.ts`). Der sichtbare Wortlaut ist ein Kurzwort, der zugängliche Name
 * nennt die Ordnung ausgeschrieben (`SegmentOption.name`).
 */
const OPTIONEN: SegmentOption<EtbOrdnung>[] = [
  { wert: 'nr', label: 'Nr.', name: 'Nr., nach laufender Nummer' },
  { wert: 'zeit', label: 'Zeit', name: 'Zeit, nach Ereigniszeit' },
];

export default function EtbOrdnungWahl({
  onWechsel = setzeEtbOrdnung,
}: {
  /** Statt die Wahl nur zu setzen: die Seite bereitet die Zielordnung vor (Fenster am Kopf). */
  onWechsel?: (ordnung: EtbOrdnung) => void;
}) {
  const ordnung = useEtbOrdnung();
  return (
    <Segmentleiste<EtbOrdnung>
      optionen={OPTIONEN}
      wert={ordnung}
      onWechsel={onWechsel}
      beschriftung="Ordnung der Zeitachse"
    />
  );
}
