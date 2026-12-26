import type { ComponentProps, ReactNode } from 'react';
import { staerkeText } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { ohneBelegt, type Tafel as TafelStand } from '../../kraefte/tafel/tafelKern';
import { abschnittLagezustand } from '../../theme/statusFarben';
import { Tafel } from '../bausteine';
import { EinheitBlock, ErwartetBlock, NichtEingeteiltBlock, type BlockLage } from './EinheitBlock';
import { KraefteKopf } from './KraefteKopf';
import { abschnittId, ERWARTET_ID } from './sprungziele';
import { BlockGerippe, OHNE_ABSCHNITT_TITEL } from './TafelGerippe';
import type { GehalteneTafel } from './useGehalteneTafel';
import { useTafelSuche, type TafelSuche } from './useTafelSuche';

/** Ab so vielen Einheiten im Abschnitt stehen die ruhigen kurz. */
const VOLL_AB = 8;

interface KraefteTafelProps {
  /** Was gezeigt wird, und was wartet, solange jemand auf der Tafel zielt. */
  gehalten: GehalteneTafel;
  abschnitte: AbrufZustand;
  isLadend: boolean;
  /** Ohne Einheiten und ohne Abschnitte steht nur der Kopf. */
  isLeer: boolean;
  onEintreffen: (nachforderungId: number) => void;
  eintreffenGesperrt?: string;
  einteilenZiel: string | null;
  zahlen: ComponentProps<typeof KraefteKopf>['zahlen'];
  lage: Omit<BlockLage, 'gefunden'>;
  /** Die gestellte Frage; ihr Ergebnis zählt, was die Tafel gerade zeigt. */
  frage: { ergebnis: (gezeigt: GezeigteTafel) => ReactNode; onAlle: () => void } | null;
  suchtext: Parameters<typeof useTafelSuche>[0];
  /** Was über der Tafel steht, um den Kopf herum. Wer dort zielt, hält sie nicht an. */
  oben: (kopf: ReactNode, suche: TafelSuche) => ReactNode;
}

export type GezeigteTafel = Pick<GehalteneTafel, 'tafel' | 'erwartet'>;

/** Die Tafel und was über ihr steht. Was andere ändern, wartet, solange hier jemand zielt oder wählt. */
export function KraefteTafel({
  gehalten,
  abschnitte,
  isLadend,
  isLeer,
  onEintreffen,
  eintreffenGesperrt,
  einteilenZiel,
  zahlen,
  lage: lageOhneSuche,
  frage,
  suchtext,
  oben,
}: KraefteTafelProps) {
  const { tafel, erwartet, wartend, uebernehmen, wurzel, bereich } = gehalten;
  const { ohne, spalten } = tafel;
  // Gesucht wird in dem, was dasteht: „1 von 1“ ohne Block fände niemand.
  const suche = useTafelSuche(suchtext, tafel, erwartet);
  const lage: BlockLage = { ...lageOhneSuche, gefunden: isLadend ? null : suche.gefunden };

  const summe = (s: TafelStand['ohne']['staerke'], isBelegt: boolean) =>
    isLadend || !lage.isStaerkeBekannt ? '—' : isBelegt ? staerkeText(s) : 'keine';
  const liste = (zeilen: readonly RasterZeile[], isVoll: boolean) =>
    zeilen.map((z) => <EinheitBlock key={z.key} zeile={z} lage={lage} isVoll={isVoll} />);

  const ohneEinheiten = [...ohne.nichtUebernommen, ...ohne.karten];
  const isOhneBelegt = ohneBelegt(ohne, erwartet.length);
  const renderOhne = () => (
    <>
      {(ohneEinheiten.length > 0 || ohne.nichtEingeteilt) && (
        <ul className="ll-einheiten">
          {liste(ohneEinheiten, ohneEinheiten.length >= VOLL_AB)}
          {ohne.nichtEingeteilt && (
            <NichtEingeteiltBlock zeile={ohne.nichtEingeteilt} lage={lage} ziel={einteilenZiel} />
          )}
        </ul>
      )}
      {erwartet.length > 0 && (
        <ul id={ERWARTET_ID} className="ll-einheiten ll-erwartete">
          {erwartet.map((z) => (
            <ErwartetBlock
              key={z.schluessel}
              zeile={z}
              lage={lage}
              onEintreffen={onEintreffen}
              gesperrt={eintreffenGesperrt}
            />
          ))}
        </ul>
      )}
    </>
  );
  const renderSpalte = (key: string) => {
    const spalte = spalten.find((s) => s.key === key)!;
    const isVoll = spalte.einheiten >= VOLL_AB;
    return spalte.gruppen.map((g) => (
      <div key={g.key} id={g.tiefe > 0 ? abschnittId(g.abschnittId) : undefined}>
        {g.tiefe > 0 && (
          <h4 className="ll-unterabschnitt">
            {g.name}
            {g.lagezustand && (
              <span className="ll-tafel-lage"> {abschnittLagezustand[g.lagezustand].label}</span>
            )}
          </h4>
        )}
        {g.karten.length > 0 && <ul className="ll-einheiten">{liste(g.karten, isVoll)}</ul>}
      </div>
    ));
  };

  return (
    <div className="ll-kraefte-tafel" aria-busy={isLadend || undefined}>
      {oben(
        <KraefteKopf
          zahlen={zahlen}
          frage={frage && { ...frage, ergebnis: frage.ergebnis({ tafel, erwartet }) }}
          wartend={{ anzahl: wartend, onUebernehmen: uebernehmen }}
        />,
        {
          ...suche,
          // Wer tippt, sucht im Stand von jetzt, auch wenn der Zeiger noch auf der Tafel ruht.
          onText: (text) => {
            uebernehmen();
            suche.onText(text);
          },
        },
      )}
      {/* Steht immer da: Ginge die Fläche unter dem Zeiger weg, meldete ihn niemand ab. */}
      <div ref={wurzel} {...bereich} className="ll-kraefte-halt">
        {!isLeer && (
          <Tafel
            spalten={[
              {
                // Das Gerippe ist eine Spalte über die ganze Breite; die erste der Tafel ist eine neue.
                key: isLadend ? 'laedt' : 'ohne',
                // Fehlen die Abschnitte, ist nicht bekannt, welche Einheit einen hat.
                titel: abschnitte === 'daten' || isLadend ? OHNE_ABSCHNITT_TITEL : 'Einheiten',
                summe: summe(ohne.staerke, ohneEinheiten.length > 0 || !!ohne.nichtEingeteilt),
                leer: !isLadend && !isOhneBelegt,
              },
              ...spalten.map((s) => ({
                key: s.key,
                titel: s.name,
                summe: summe(s.staerke, s.einheiten > 0),
                lage: s.lagezustand ? abschnittLagezustand[s.lagezustand].label : undefined,
                leer: !isLadend && s.einheiten === 0,
                id: s.abschnittId === null ? undefined : abschnittId(s.abschnittId),
              })),
            ]}
            block={(key) =>
              isLadend ? <BlockGerippe /> : key === 'ohne' ? renderOhne() : renderSpalte(key)
            }
          />
        )}
      </div>
    </div>
  );
}
