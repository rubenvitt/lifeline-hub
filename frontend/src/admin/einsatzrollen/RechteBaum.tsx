import { Checkbox } from 'antd';
import { useRollen } from '../../components/instrument';
import type { EinsatzRecht } from '../../einsatz/rechte';
import { EINSATZ_RECHT, RECHTE_GRUPPE } from '../../einsatz/rollenVokabular';
import NeuMarke from './NeuMarke';
import { umschalten, zustand, type BaumGruppe, type Rechtemenge } from './rechteMenge';

/**
 * Baum der Rechte auf den Einsatz (LLH-2282, Entwurf §10): je Gruppe des Katalogs ein Kästchen,
 * das alle ihre Rechte schaltet und den Teilzustand zeigt, darunter eingerückt die einzelnen
 * Rechte. Ein Recht, das dieser Client nicht kennt (neuer Server), steht mit seinem Schlüssel da.
 * Rechte, die seit dem Katalogstand der Rolle dazukamen (`neu`, LLH-2528), tragen die Marke „neu“,
 * ihre Gruppe ebenso.
 */
export interface RechteBaumProps {
  gruppen: BaumGruppe[];
  menge: Rechtemenge;
  onChange: (neu: Set<string>) => void;
  gesperrt: boolean;
  /** Seit dem Katalogstand der Rolle neue Rechte (LLH-2528); leer ohne Hinweis. */
  neu?: Rechtemenge;
}

const LEER: Rechtemenge = new Set();

function rechtName(recht: string): string {
  return EINSATZ_RECHT[recht as EinsatzRecht] ?? recht;
}

export default function RechteBaum({
  gruppen,
  menge,
  onChange,
  gesperrt,
  neu = LEER,
}: RechteBaumProps) {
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
            {g.rechte.some((r) => neu.has(r)) ? <NeuMarke /> : null}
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
                  {neu.has(recht) ? <NeuMarke /> : null}
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
