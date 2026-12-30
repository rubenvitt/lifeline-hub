import { Status } from '../components/instrument';
import { useAnzeigeKonventionen } from '../anzeige/AnzeigeKonventionenContext';

/**
 * Orthogonale Kenntnisnahme-Achse, NICHT Teil der Status-Phase: `normal` „✓ Quittiert"
 * (optional von wem/wann), sonst neutral „Quittung offen". Ohne Tooltip (LFH-959): das Wort im
 * Chip trägt die Aussage, „Quittieren" heißt in der Oberfläche nur Empfang bestätigt.
 */
export default function QuittungIndikator({
  quittiert,
  von,
  am,
}: {
  quittiert: boolean;
  von?: string | null;
  am?: string | null;
}) {
  // Quittierzeit in der Anzeigezone (LFH-692).
  const { zeitpunkt } = useAnzeigeKonventionen();
  if (!quittiert) return <Status groesse="klein" ton="neutral" wort="Quittung offen" />;
  const zeit = zeitpunkt(am);
  return (
    <Status
      groesse="klein"
      ton="normal"
      // Name und Zeit zusammen sind breiter als die Karte am Handy.
      umbrechen
      wort={`✓ Quittiert${von ? ` von ${von}` : ''}${zeit ? ` ${zeit}` : ''}`}
    />
  );
}
