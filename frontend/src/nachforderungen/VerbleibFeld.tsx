import { useMemo } from 'react';
import { Select } from '../components/Select';
import { NUR_EINSATZ, verbleibOptionen } from './verbleib';
import type { ZielAbschnitt, ZielRaum } from './zielVorschlaege';

/**
 * „Verbleib“ einer eingetroffenen Einheit: wo sie steht, nachdem sie übernommen ist. Eine Einheit
 * hat kein Ortsfeld, darum nur Raum, Abschnitt oder nur im Einsatz (Entscheidung 1).
 */
export default function VerbleibFeld({
  id,
  value,
  onChange,
  raeume,
  abschnitte,
  raeumeFrei,
  abschnitteFrei,
}: {
  id?: string;
  value?: string;
  onChange?: (wert: string) => void;
  raeume: readonly ZielRaum[];
  abschnitte: readonly ZielAbschnitt[];
  raeumeFrei: boolean;
  abschnitteFrei: boolean;
}) {
  const optionen = useMemo(
    () => verbleibOptionen(raeume, abschnitte, raeumeFrei, abschnitteFrei),
    [raeume, abschnitte, raeumeFrei, abschnitteFrei],
  );
  return (
    <Select<string>
      id={id}
      aria-label="Verbleib"
      value={value}
      onChange={(v) => onChange?.(v ?? NUR_EINSATZ)}
      options={optionen}
    />
  );
}
