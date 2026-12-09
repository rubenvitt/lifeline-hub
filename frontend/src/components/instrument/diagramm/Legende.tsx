/**
 * Legende zum Ausblenden (LLH-2365, ADR-0139): je Reihe ein Schalter mit `aria-pressed`.
 *
 * Festlegungen, jede im Test gepinnt (`Legende.test.tsx`):
 *  - **Ein Eintrag ist ein Knopf**: Zeiger, Enter und Leertaste schalten, jeder ist ein Tab-Stopp.
 *  - **Zustand nicht nur durch Farbe**: ausgeblendet heißt durchgestrichenes Wort, leeres
 *    Farbkästchen (nur Rand) und `aria-pressed="false"`.
 *  - **Die letzte sichtbare Reihe bleibt an** (`aria-disabled`, kein Umschalten).
 *  - **Farben vom Aufrufer.** Der Zustand gehört dem Aufrufer (`aus`, `onSchalte`).
 */
import type { ReactNode } from 'react';
import { schriftStil, useRollen } from '../rollenwerte';
import { istAusblendbar } from './legendeKern';

export interface LegendeProps<K extends string> {
  folge: readonly K[];
  wort: (k: K) => ReactNode;
  farbe: (k: K) => string;
  aus: ReadonlySet<K>;
  onSchalte: (k: K) => void;
  kennung?: string;
}

export default function Legende<K extends string>({
  folge,
  wort,
  farbe,
  aus,
  onSchalte,
  kennung,
}: LegendeProps<K>) {
  const { token, rollen } = useRollen();
  return (
    <ul
      aria-label="Legende"
      data-lfh={kennung}
      style={{
        listStyle: 'none',
        margin: 0,
        padding: 0,
        display: 'flex',
        flexWrap: 'wrap',
        gap: `${token.paddingXXS}px ${token.paddingSM}px`,
      }}
    >
      {folge.map((k) => {
        const versteckt = aus.has(k);
        const sperre = !versteckt && !istAusblendbar(folge, aus, k);
        return (
          <li key={k} style={{ display: 'flex' }}>
            <button
              type="button"
              data-lfh="legende-eintrag"
              aria-pressed={!versteckt}
              aria-disabled={sperre || undefined}
              onClick={() => {
                if (!sperre) onSchalte(k);
              }}
              style={{
                all: 'unset',
                cursor: sperre ? 'default' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: token.marginXS,
                padding: `${token.paddingXXS}px 2px`,
                borderRadius: 4,
                ...schriftStil('textKlein'),
                color: versteckt ? rollen.text2 : rollen.gedaempft,
                textDecoration: versteckt ? 'line-through' : undefined,
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  boxSizing: 'border-box',
                  border: `1px solid ${farbe(k)}`,
                  background: versteckt ? 'transparent' : farbe(k),
                }}
              />
              {wort(k)}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
