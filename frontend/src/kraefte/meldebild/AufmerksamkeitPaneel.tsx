import { Button } from 'antd';
import { monoStil, Paneel, schriftStil, useRollen } from '../../components/instrument';
import { statusFlaeche } from '../../components/instrument/statusFlaeche';
import type { HinweisEintrag } from './hinweise';

/**
 * „Braucht Aufmerksamkeit“ (LLH-2241, design.md D3): was an welcher Einheit hakt, gesammelt über
 * der Liste. Ein Eintrag je Einheit und Grund, ein Klick öffnet den Seitenblick der Einheit. Ohne
 * Eintrag steht nichts da — kein „alles in Ordnung“, das eine unvollständige Lage behauptete.
 *
 * Nicht `AlarmZeile`: deren Arten und ihr „Nichts brennt“ gehören der Lage, hier geht es um
 * Einheiten. Die Fläche je Eintrag kommt aus derselben `statusFlaeche`.
 */

/** Ab mehr als so vielen Einträgen bündelt das Paneel; der Rest steht hinter „alle n zeigen“. */
export const AUFMERKSAMKEIT_SICHTBAR = 6;

interface AufmerksamkeitPaneelProps {
  eintraege: readonly HinweisEintrag[];
  onWahl: (einheitId: number, mittelKey: string | null) => void;
  /** Stellt die Sicht auf „Aufmerksamkeit“. */
  onAlle: () => void;
}

export default function AufmerksamkeitPaneel({
  eintraege,
  onWahl,
  onAlle,
}: AufmerksamkeitPaneelProps) {
  const { token, rollen } = useRollen();
  if (eintraege.length === 0) return null;
  const gebuendelt = eintraege.length > AUFMERKSAMKEIT_SICHTBAR;
  const sichtbar = gebuendelt ? eintraege.slice(0, AUFMERKSAMKEIT_SICHTBAR) : eintraege;
  return (
    <div data-lfh="kraefte-aufmerksamkeit">
      <Paneel
        titel="Braucht Aufmerksamkeit"
        meta={<span style={monoStil('mono')}>{eintraege.length}</span>}
        aktion={
          gebuendelt ? (
            <Button type="link" onClick={onAlle} style={{ paddingInline: 0 }}>
              alle {eintraege.length} zeigen
            </Button>
          ) : undefined
        }
      >
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {sichtbar.map((h) => {
            const f = statusFlaeche(rollen, h.rolle);
            return (
              <li key={`${h.einheitKey}-${h.art}-${h.mittelKey ?? ''}`}>
                <button
                  type="button"
                  data-lfh="aufmerksamkeit-eintrag"
                  data-ton={h.rolle}
                  onClick={() => onWahl(h.einheitId, h.mittelKey)}
                  style={{
                    ...schriftStil('text'),
                    display: 'flex',
                    alignItems: 'center',
                    gap: token.marginXS,
                    inlineSize: '100%',
                    minBlockSize: token.controlHeight,
                    paddingInline: token.padding,
                    paddingBlock: token.paddingXXS,
                    border: 0,
                    borderBlockEnd: `1px solid ${rollen.linie}`,
                    boxShadow: `inset 3px 0 0 ${f.kante}`,
                    background: 'transparent',
                    color: rollen.text,
                    textAlign: 'start',
                    cursor: 'pointer',
                  }}
                >
                  <span style={{ fontWeight: 600 }}>{h.einheit}</span>
                  <span style={{ color: f.text }}>{h.text}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </Paneel>
    </div>
  );
}
