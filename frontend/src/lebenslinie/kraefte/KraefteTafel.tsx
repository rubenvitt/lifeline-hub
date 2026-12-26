import { useMemo, useRef, type ComponentProps, type Key, type ReactNode } from 'react';
import { staerkeText } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { Nachforderung } from '../../api/types';
import { useZuflussSchleuse, useZuflussSteuerung } from '../../components/useZuflussSchleuse';
import type { ErwarteteZeile } from '../../kraefte/erwartet';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import {
  halteTafel,
  ohneBelegt,
  tafelKarten,
  type Tafel as TafelStand,
} from '../../kraefte/tafel/tafelKern';
import { abschnittLagezustand } from '../../theme/statusFarben';
import { Tafel } from '../bausteine';
import { EinheitBlock, ErwartetBlock, NichtEingeteiltBlock, type BlockLage } from './EinheitBlock';
import { KraefteKopf } from './KraefteKopf';
import { abschnittId, ERWARTET_ID } from './sprungziele';
import { BlockGerippe, OHNE_ABSCHNITT_TITEL } from './TafelGerippe';

/** Ab so vielen Einheiten im Abschnitt stehen die ruhigen kurz. */
const VOLL_AB = 8;

interface KraefteTafelProps {
  /** Der Stand von jetzt; gezeigt wird er, sobald niemand mehr auf der Tafel zielt. */
  frisch: TafelStand;
  abschnitte: AbrufZustand;
  isLadend: boolean;
  /** Ohne Einheiten und ohne Abschnitte steht nur der Kopf. */
  isLeer: boolean;
  erwartet: readonly ErwarteteZeile<Nachforderung>[];
  onEintreffen: (nachforderungId: number) => void;
  eintreffenGesperrt?: string;
  einteilenZiel: string | null;
  zahlen: ComponentProps<typeof KraefteKopf>['zahlen'];
  lage: BlockLage;
  frage: ComponentProps<typeof KraefteKopf>['frage'];
  /**
   * Was über der Tafel steht, um den Kopf herum. Es gehört zu ihrem Bereich: Auf dem Weg zu „Änderungen
   * übernehmen“ führt der Zeiger darüber, und die Taste darf dabei nicht verschwinden.
   */
  oben: (kopf: ReactNode) => ReactNode;
  /** Ein Fenster zu einer Einheit ist offen: Auch dann rückt nichts. */
  halten: boolean;
}

type Erwartete = KraefteTafelProps['erwartet'];

/** Was auf der Tafel wartet, solange hier jemand zielt: Einheiten und Erwartete. */
interface TafelZeile {
  key: string;
  platz: string;
}
const zeileKey = (z: TafelZeile) => z.key;
const zeilePlatz = (z: TafelZeile) => z.platz;

/** Die Erwarteten in der gehaltenen Folge. Was wegfällt, geht sofort, was dazukam, wartet. */
function holdErwartete(frisch: Erwartete, folge: readonly Key[]) {
  const jeKey = new Map<Key, Erwartete[number]>(frisch.map((z) => [z.schluessel, z]));
  const zeilen = folge.flatMap((key) => jeKey.get(key) ?? []);
  return { zeilen, neu: frisch.length - zeilen.length };
}

/** Die Tafel und was über ihr steht. Was andere ändern, wartet, solange hier jemand zielt oder wählt. */
export function KraefteTafel({
  frisch,
  abschnitte,
  isLadend,
  isLeer,
  erwartet: erwartetFrisch,
  onEintreffen,
  eintreffenGesperrt,
  einteilenZiel,
  zahlen,
  lage,
  frage,
  oben,
  halten,
}: KraefteTafelProps) {
  const wurzel = useRef<HTMLDivElement>(null);
  const zufluss = useZuflussSteuerung<TafelZeile>();
  const zeilen = useMemo(
    () => [
      ...tafelKarten(frisch).map((k) => ({ key: k.zeile.key, platz: k.platz })),
      ...erwartetFrisch.map((z) => ({ key: z.schluessel, platz: 'erwartet' })),
    ],
    [frisch, erwartetFrisch],
  );
  const bereich = useZuflussSchleuse(zufluss, {
    zeilen,
    schluessel: zeileKey,
    aktiv: true,
    gruppeVon: zeilePlatz,
    mitGerippe: false,
    wurzel,
    halten,
  });
  const { stand } = zufluss;
  const gehalten = useMemo(
    () => (stand.art === 'gefroren' ? halteTafel(frisch, stand.folge, stand.gruppeVon) : null),
    [frisch, stand],
  );
  const erwartete = useMemo(
    () => (stand.art === 'gefroren' ? holdErwartete(erwartetFrisch, stand.folge) : null),
    [erwartetFrisch, stand],
  );
  const { ohne, spalten } = gehalten?.tafel ?? frisch;
  const erwartet = erwartete?.zeilen ?? erwartetFrisch;
  const wartend = (gehalten ? gehalten.neu + gehalten.umgehaengt : 0) + (erwartete?.neu ?? 0);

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
    <div ref={wurzel} {...bereich} className="ll-kraefte-tafel" aria-busy={isLadend || undefined}>
      {oben(
        <KraefteKopf
          zahlen={zahlen}
          frage={frage}
          wartend={{ anzahl: wartend, onUebernehmen: zufluss.nachBenutzeraktion }}
        />,
      )}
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
  );
}
