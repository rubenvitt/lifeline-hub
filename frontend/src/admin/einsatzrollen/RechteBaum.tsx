import { Checkbox } from 'antd';
import { useRollen } from '../../components/instrument';
import type { EinsatzRecht } from '../../einsatz/rechte';
import { EINSATZ_RECHT, RECHTE_GRUPPE } from '../../einsatz/rollenVokabular';
import { umschalten, zustand, type BaumGruppe, type Rechtemenge } from './rechteMenge';

/**
 * Baum der Rechte auf den Einsatz (LLH-2282, Entwurf §10): je Gruppe des Katalogs ein Kästchen,
 * das alle ihre Rechte schaltet und den Teilzustand zeigt, darunter eingerückt die einzelnen
 * Rechte. Ein Recht, das dieser Client nicht kennt (neuer Server), steht mit seinem Schlüssel da.
 */
export interface RechteBaumProps {
  gruppen: BaumGruppe[];
  menge: Rechtemenge;
  onChange: (neu: Set<string>) => void;
  gesperrt: boolean;
}

function rechtName(recht: string): string {
  return EINSATZ_RECHT[recht as EinsatzRecht] ?? recht;
}

export default function RechteBaum({ gruppen, menge, onChange, gesperrt }: RechteBaumProps) {
  const { token } = useRollen();
  return (
    <ul style={{ listStyle: 'none', margin: 0, padding: 0 }} aria-label="Rechte im Einsatz">
      {gruppen.map((g) => {
        const z = zustand(g, menge);
        const name = RECHTE_GRUPPE[g.key] ?? g.key;
        return (
          <li key={g.key}>
            <Checkbox
              checked={z === 'an'}
              indeterminate={z === 'teil'}
              aria-checked={z === 'teil' ? 'mixed' : z === 'an'}
              disabled={gesperrt}
              style={{ fontWeight: 600 }}
              onChange={() => onChange(umschalten(g, menge))}
            >
              {name}
            </Checkbox>
            <ul
              aria-label={name}
              style={{ listStyle: 'none', margin: 0, paddingInlineStart: token.paddingLG }}
            >
              {g.rechte.map((recht) => (
                <li key={recht}>
                  <Checkbox
                    checked={menge.has(recht)}
                    disabled={gesperrt}
                    onChange={() => onChange(umschalten(recht, menge))}
                  >
                    {rechtName(recht)}
                  </Checkbox>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
