import { useState, type CSSProperties } from 'react';
import { Button, type GlobalToken } from 'antd';
import { monoStil, Paneel, schriftStil, useRollen } from '../../components/instrument';
import { statusFlaeche } from '../../components/instrument/statusFlaeche';
import type { HinweisEintrag } from './hinweise';
import {
  AUFMERKSAMKEIT_SICHTBAR,
  hinweisSchluessel,
  merkeHalt,
  plaetzeImHalten,
  type Halt,
  type Platz,
} from './aufmerksamkeitPlaetze';

/**
 * „Braucht Aufmerksamkeit“ (LLH-2241, design.md D3): was an welcher Einheit hakt, gesammelt über
 * der Liste. Ein Eintrag je Einheit und Grund, ein Klick öffnet den Seitenblick der Einheit. Ohne
 * Eintrag steht nichts da — kein „alles in Ordnung“, das eine unvollständige Lage behauptete.
 *
 * Nicht `AlarmZeile`: deren Arten und ihr „Kein akuter Handlungsbedarf“ gehören der Lage, hier geht es um
 * Einheiten. Die Fläche je Eintrag kommt aus derselben `statusFlaeche`.
 *
 * Hält die Einheitenliste darunter ihren Zufluss (`halten`, LLH-2246), hält das Paneel seine Höhe:
 * die gezeigten Plätze bleiben, ihr Inhalt ist frisch, Erledigtes lässt eine leere Zeile, Neues
 * wartet und steht als „n neu“ im Kopf (`aufmerksamkeitPlaetze.ts`). Sonst rutschte die Liste
 * unter dem Zeiger (`frontend/AGENTS.md`, „Zufluss der `Datensicht`“).
 */

interface AufmerksamkeitPaneelProps {
  eintraege: readonly HinweisEintrag[];
  onWahl: (einheitId: number, mittelKey: string | null) => void;
  /** Stellt die Sicht auf „Aufmerksamkeit“. */
  onAlle: () => void;
  /** Die Liste darunter hält ihren Zufluss: das Paneel hält seine Plätze (LLH-2246). */
  halten?: boolean;
}

/** Form einer Zeile, geteilt von Eintrag und leerer Zeile: gleiche Mindesthöhe und Unterkante. */
function zeilenStil(token: GlobalToken, linie: string): CSSProperties {
  return {
    ...schriftStil('text'),
    display: 'flex',
    alignItems: 'center',
    gap: token.marginXS,
    inlineSize: '100%',
    minBlockSize: token.controlHeight,
    paddingInline: token.padding,
    paddingBlock: token.paddingXXS,
    border: 0,
    borderBlockEnd: `1px solid ${linie}`,
    boxSizing: 'border-box',
  };
}

export default function AufmerksamkeitPaneel({
  eintraege,
  onWahl,
  onAlle,
  halten = false,
}: AufmerksamkeitPaneelProps) {
  const { token, rollen } = useRollen();
  /**
   * Gemerkt beim Wechsel auf `halten`, im Render angepasst (Zustand aus einer Prop ableiten): so
   * steht schon das erste Bild nach dem Wechsel auf den gemerkten Plätzen.
   */
  const [halt, setHalt] = useState<Halt | null>(() => (halten ? merkeHalt(eintraege) : null));
  if (halten && halt === null) setHalt(merkeHalt(eintraege));
  if (!halten && halt !== null) setHalt(null);
  const gehalten = halten ? (halt ?? merkeHalt(eintraege)) : null;

  if (gehalten ? gehalten.plaetze.length === 0 : eintraege.length === 0) return null;
  const gebuendelt = eintraege.length > AUFMERKSAMKEIT_SICHTBAR;
  const imHalten = gehalten ? plaetzeImHalten(gehalten, eintraege) : null;
  const plaetze: Platz[] =
    imHalten?.plaetze ??
    eintraege.slice(0, AUFMERKSAMKEIT_SICHTBAR).map((eintrag) => ({ art: 'eintrag', eintrag }));
  const neu = imHalten?.neu ?? 0;
  const zeile = zeilenStil(token, rollen.linie);
  return (
    <div data-lfh="kraefte-aufmerksamkeit">
      <Paneel
        titel="Braucht Aufmerksamkeit"
        meta={
          <span style={monoStil('mono')}>
            {neu > 0 ? `${eintraege.length} · ${neu} neu` : eintraege.length}
          </span>
        }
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
          {plaetze.map((p) => {
            if (p.art === 'frei') {
              return (
                <li key={p.schluessel} data-lfh="aufmerksamkeit-frei" aria-hidden="true">
                  <div style={zeile}>{'\u00a0'}</div>
                </li>
              );
            }
            const h = p.eintrag;
            const f = statusFlaeche(rollen, h.rolle);
            return (
              <li key={hinweisSchluessel(h)}>
                <button
                  type="button"
                  data-lfh="aufmerksamkeit-eintrag"
                  data-ton={h.rolle}
                  onClick={() => onWahl(h.einheitId, h.mittelKey)}
                  style={{
                    ...zeile,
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
