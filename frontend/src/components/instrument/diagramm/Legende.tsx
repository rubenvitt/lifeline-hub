/**
 * Legende eines Diagramms (ADR-0139): fest oder zum Ausblenden (LLH-2365). Ein Baustein für alle
 * Diagramme, damit Kästchen und Schrift überall gleich aussehen (LLH-2562).
 *
 * Festlegungen, jede im Test gepinnt (`Legende.test.tsx`):
 *  - **Fest ohne `onSchalte`**: eine Liste ohne Knöpfe, für Phasen eines Vorgangs (Wasserfall,
 *    Kräfteverlauf), die man nicht einzeln ausblendet.
 *  - **Schaltbar mit `onSchalte`**: ein Eintrag ist ein Knopf; Zeiger, Enter und Leertaste schalten,
 *    jeder ist ein Tab-Stopp.
 *  - **Zustand nicht nur durch Farbe**: ausgeblendet heißt durchgestrichenes Wort, leeres
 *    Kästchen (nur Rand) und `aria-pressed="false"`.
 *  - **Die letzte sichtbare Reihe bleibt an** (`aria-disabled`, kein Umschalten).
 *  - **Ein Kästchen** ({@link KAESTCHEN}): Füllung und Kante vom Aufrufer, eine offene Spanne
 *    gestrichelt wie im Bild (`gestrichelt`, Füllung meist `transparent`).
 *  - **Farben vom Aufrufer.** Der Zustand gehört dem Aufrufer (`aus`, `onSchalte`).
 */
import type { ReactNode } from 'react';
import { schriftStil, useRollen } from '../rollenwerte';
import { istAusblendbar } from './legendeKern';

/** Farbe eines Eintrags: eine Farbe (Füllung = Kante) oder Füllung und Kante getrennt. */
export type LegendenFarbe =
  | string
  | {
      fuellung: string;
      kante: string;
      /** Offene Spanne: Kante gestrichelt. */ gestrichelt?: boolean;
    };

/** Maße des Kästchens in px; eine Spanne ist breiter als hoch. */
const KAESTCHEN = { breite: 12, hoehe: 10 } as const;

const KEINE: ReadonlySet<never> = new Set();

export interface LegendeProps<K extends string> {
  folge: readonly K[];
  wort: (k: K) => ReactNode;
  farbe: (k: K) => LegendenFarbe;
  /** Ausgeblendete Reihen; nur mit `onSchalte`. */
  aus?: ReadonlySet<K>;
  /** Macht die Legende schaltbar; ohne bleibt sie fest. */
  onSchalte?: (k: K) => void;
  kennung?: string;
}

export default function Legende<K extends string>({
  folge,
  wort,
  farbe,
  aus = KEINE,
  onSchalte,
  kennung,
}: LegendeProps<K>) {
  const { token, rollen } = useRollen();
  const eintrag = {
    display: 'flex',
    alignItems: 'center',
    gap: token.marginXS,
    ...schriftStil('textKlein'),
    color: rollen.gedaempft,
  } as const;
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
        if (!onSchalte) {
          return (
            <li key={k} data-lfh="legende-eintrag" style={eintrag}>
              <Kaestchen farbe={farbe(k)} />
              {wort(k)}
            </li>
          );
        }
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
                padding: `${token.paddingXXS}px 2px`,
                borderRadius: 4,
                ...eintrag,
                color: versteckt ? rollen.text2 : rollen.gedaempft,
                textDecoration: versteckt ? 'line-through' : undefined,
              }}
            >
              <Kaestchen farbe={farbe(k)} leer={versteckt} />
              {wort(k)}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Kaestchen({ farbe, leer = false }: { farbe: LegendenFarbe; leer?: boolean }) {
  const f = typeof farbe === 'string' ? { fuellung: farbe, kante: farbe } : farbe;
  return (
    <span
      aria-hidden="true"
      data-lfh="legende-kaestchen"
      style={{
        flex: 'none',
        width: KAESTCHEN.breite,
        height: KAESTCHEN.hoehe,
        borderRadius: 2,
        boxSizing: 'border-box',
        border: `1px ${f.gestrichelt ? 'dashed' : 'solid'} ${f.kante}`,
        backgroundColor: leer ? 'transparent' : f.fuellung,
      }}
    />
  );
}
