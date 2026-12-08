import { useMemo } from 'react';
import { Select } from '../components/Select';
import { KEINE_BERECHTIGUNG } from '../einsatz/modulRegistry';
import { NUR_EINSATZ, raumBelegbar, verbleibAbschnitt, verbleibRaum } from './verbleib';
import type { ZielAbschnitt, ZielRaum } from './zielVorschlaege';

interface VerbleibOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/**
 * Die Auswahl „Verbleib“ (LLH-2296, Entscheidungen 1 und 4), rein: „Nur im Einsatz“, die
 * belegbaren Bereitstellungsräume und die Einsatzabschnitte. Ein Modul ohne Recht steht als
 * gesperrte Zeile mit dem Grund in seiner Gruppe; eine leere Gruppe fällt weg.
 */
export function verbleibOptionen(
  raeume: readonly ZielRaum[],
  abschnitte: readonly ZielAbschnitt[],
  raeumeFrei: boolean,
  abschnitteFrei: boolean,
): (VerbleibOption | { label: string; options: VerbleibOption[] })[] {
  const gesperrt = (sache: string): VerbleibOption => ({
    value: `${sache}:gesperrt`,
    label: KEINE_BERECHTIGUNG,
    disabled: true,
  });
  const raumOptionen = raeumeFrei
    ? raeume.filter(raumBelegbar).map((r) => ({ value: verbleibRaum(r.id), label: r.bezeichnung }))
    : [gesperrt('br')];
  const abschnittOptionen = abschnitteFrei
    ? abschnitte.map((a) => ({ value: verbleibAbschnitt(a.id), label: a.name }))
    : [gesperrt('abschnitt')];
  return [
    { value: NUR_EINSATZ, label: 'Nur im Einsatz' },
    ...[
      { label: 'Bereitstellungsräume', options: raumOptionen },
      { label: 'Einsatzabschnitte', options: abschnittOptionen },
    ].filter((g) => g.options.length > 0),
  ];
}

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
