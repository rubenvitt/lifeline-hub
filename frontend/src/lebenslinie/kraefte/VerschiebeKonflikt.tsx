import { useEffect } from 'react';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { Taste } from '../bausteine';

interface VerschiebeKonfliktProps {
  /** „Von Meyer um 1412 geändert: Nord“ */
  text: string;
  /** Wohin es trotzdem ginge: „nach Nord“, „ohne Abschnitt“. */
  wohin: string;
  gesperrt?: string;
  /** An der Einheit läuft noch ein Schritt. */
  laeuft: boolean;
  onLassen: () => void;
  onTrotzdem: () => void;
}

/**
 * Ein anderer hat die Einheit inzwischen verschoben. Überschrieben wird nur mit einer zweiten
 * Handlung, und 400 ms lang nimmt keine der Tasten etwas an: Die Frage kommt ungerufen, und ein Druck,
 * der etwas anderem galt, entschiede sie sonst.
 */
export function VerschiebeKonflikt({
  text,
  wohin,
  gesperrt,
  laeuft,
  onLassen,
  onTrotzdem,
}: VerschiebeKonfliktProps) {
  const riegel = useBestaetigungsRiegel();
  useEffect(() => {
    riegel.angefragt();
    // Nur beim Erscheinen; eine andere Frage hat einen anderen `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const decide = (weiter: () => void) => () => {
    if (!riegel.gesperrt()) weiter();
  };
  return (
    <>
      <p role="alert" className="ll-akte-folge ll-akte-ablehnung">
        {text}
      </p>
      <Taste onClick={decide(onLassen)}>So lassen</Taste>
      <Taste gesperrt={gesperrt} laeuft={laeuft} onClick={decide(onTrotzdem)}>
        Trotzdem {wohin}
      </Taste>
    </>
  );
}
