import { Select } from '../components/Select';
import { FELD_KLASSE } from '../components/instrument';
import type { FilterZiel } from './empfaengerFilterKern';

/**
 * Empfängerfilter beider Reiter „Einzelaufträge“ und „Einsatzbefehle“ (Spec `auftraege-befehle`,
 * „Beide Reiter gleich gebaut, mit Empfängerfilter“; LLH-1173 design.md D7). Der Wert ist
 * kodiert als `abschnitt:<id>` bzw. `einheit:<id>`; die Aufträge reichen ihn an den Server
 * (`parseEmpfaengerFilter`), die Befehle prüfen im Client (`matchesEmpfaenger`).
 */
export default function EmpfaengerFilter({
  abschnitte,
  einheiten,
  value,
  onChange,
}: {
  abschnitte: FilterZiel[];
  einheiten: FilterZiel[];
  value: string | undefined;
  onChange: (wert: string | undefined) => void;
}) {
  const optionen = [
    {
      label: 'Einsatzabschnitte',
      options: abschnitte.map((a) => ({ value: `abschnitt:${a.id}`, label: a.name })),
    },
    {
      label: 'Einheiten',
      options: einheiten.map((e) => ({ value: `einheit:${e.id}`, label: e.name })),
    },
  ];
  return (
    <div className={FELD_KLASSE} style={{ width: '100%', maxWidth: 'var(--lfh-feld-schmal)' }}>
      <Select
        allowClear
        placeholder="Empfänger filtern"
        value={value}
        onChange={(v) => onChange(v ?? undefined)}
        options={optionen}
      />
    </div>
  );
}
