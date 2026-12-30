import { useNavigate } from 'react-router';
import { Paneel, useRollen } from '../../components/instrument';
import { statusFlaeche } from '../../components/instrument/statusFlaeche';
import { ZeilenFehler } from '../../components/SpeicherHinweis';
import type { AbloesungPlanen } from '../meldebild/abloesungAusweg';
import type { Hinweis } from '../meldebild/hinweise';
import {
  AuswegKnopf,
  DesinfektionKnopf,
  RueckmeldungKnopf,
  type DesinfektionErfassen,
  type RueckmeldungErfassen,
} from './Ausweg';
import { HERVORGEHOBEN } from '../../components/Datensicht';
import { alarmGrund, innenkante, stattKante } from '../../theme/randkante';

export function istDienstHinweis(h: Hinweis): boolean {
  return h.art === 'dienst_zu_lang' || h.art === 'ruhe_zu_kurz';
}

export function istRueckmeldungHinweis(h: Hinweis): boolean {
  return h.art === 'rueckmeldung_keine' || h.art === 'rueckmeldung_ueberfaellig';
}

interface EinheitHinweiseProps {
  /** Dieselben Hinweise wie an der Karte der Tafel (`kraefte/meldebild/hinweise.ts`). */
  hinweise: readonly Hinweis[];
  /** Markiertes Mittel (`?mittel=`): sein Hinweis wird hervorgehoben. */
  markiert: string | null;
  /** Ausweg der Rückmeldung; fehlt er, gibt es keinen Knopf (etwa ohne lesbare Meldungen). */
  rueckmeldungErfassen: RueckmeldungErfassen | null;
  /** Ausweg der Dienst-Hinweise; fehlt er, gibt es keinen Knopf. */
  abloesungPlanen: AbloesungPlanen | null;
  /** Ausweg „Desinfektion erfassen“ je Mittel; `null` für jeden anderen Zustand des Postens. */
  desinfektionErfassen: (mittelKey: string) => DesinfektionErfassen | null;
  /** Name des Postens zu einem Hinweis, für den zugänglichen Namen des Knopfs. */
  postenName: (mittelKey: string) => string | null;
  /** „Ansehen“ an einem Ausfall- oder Material-Hinweis: Reiter wählen, Zeile hervorheben. */
  onAnsehen: (mittelKey: string) => void;
}

/**
 * Hinweise der Einheit im Arbeitsplatz (LLH-2559, vorher im Seitenblick der Seite „Kräfte“), jeder
 * mit seinem Ausweg als Knopf (`frontend/AGENTS.md`, „Ein Hinweis trägt seinen Ausweg“):
 * „Rückmeldung erfassen“, „Ablösung planen“, „Desinfektion erfassen“; ein Ausfall oder ein anderer
 * Material-Hinweis trägt „Ansehen“ und führt zur Zeile des Mittels. Ohne Hinweise steht nichts.
 */
export default function EinheitHinweise({
  hinweise,
  markiert,
  rueckmeldungErfassen,
  abloesungPlanen,
  desinfektionErfassen,
  postenName,
  onAnsehen,
}: EinheitHinweiseProps) {
  const { token, rollen } = useRollen();
  const navigate = useNavigate();
  if (hinweise.length === 0) return null;
  return (
    <Paneel titel="Hinweise" koerperPolster>
      <ul
        data-lfh="arbeitsplatz-hinweise"
        style={{
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: token.marginXXS,
        }}
      >
        {hinweise.map((h) => {
          const desinfektion =
            h.art === 'material' && h.mittelKey != null ? desinfektionErfassen(h.mittelKey) : null;
          const grund =
            desinfektion && 'onErfassen' in desinfektion ? (desinfektion.fehler ?? null) : null;
          const ausweg =
            rueckmeldungErfassen && istRueckmeldungHinweis(h) ? (
              <RueckmeldungKnopf erfassen={rueckmeldungErfassen} />
            ) : abloesungPlanen && istDienstHinweis(h) ? (
              <AuswegKnopf
                lfh="abloesung-planen"
                text="Ablösung planen"
                onClick={
                  'ziel' in abloesungPlanen ? () => void navigate(abloesungPlanen.ziel) : undefined
                }
                gesperrt={'gesperrt' in abloesungPlanen ? abloesungPlanen.gesperrt : null}
                wartet={'wartet' in abloesungPlanen}
              />
            ) : desinfektion ? (
              <DesinfektionKnopf erfassen={desinfektion} posten={postenName(h.mittelKey!)} />
            ) : h.mittelKey != null ? (
              <AuswegKnopf
                lfh="hinweis-ansehen"
                text="Ansehen"
                name={`${h.text} ansehen`}
                onClick={() => onAnsehen(h.mittelKey!)}
                gesperrt={null}
              />
            ) : null;
          const flaeche = statusFlaeche(rollen, h.rolle);
          return (
            <li
              key={`${h.art}-${h.mittelKey ?? ''}`}
              data-lfh="arbeitsplatz-hinweis"
              data-ton={h.rolle}
              data-mittel={h.mittelKey != null ? `hinweis-${h.mittelKey}` : undefined}
              // Hervorgehoben bleibt die Kante der Rolle (Inline-Schatten), die Fläche zeigt die Marke.
              className={
                h.mittelKey != null && h.mittelKey === markiert ? HERVORGEHOBEN : undefined
              }
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: token.marginXS,
                color: flaeche.text,
                boxShadow: innenkante(flaeche.kante),
                // Die Hervorhebung bringt ihre eigene Fläche mit.
                background:
                  h.rolle === 'alarm' && !(h.mittelKey != null && h.mittelKey === markiert)
                    ? alarmGrund()
                    : undefined,
                paddingInlineStart: token.paddingSM,
                paddingBlock: token.paddingXXS,
              }}
            >
              <span {...stattKante(h.rolle)}>{h.text}</span>
              {ausweg}
              {grund && (
                <span style={{ flexBasis: '100%' }}>
                  <ZeilenFehler fehler={grund.fehler} fallback={grund.fallback} />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Paneel>
  );
}
