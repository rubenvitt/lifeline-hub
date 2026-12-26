import { useMemo, useRef } from 'react';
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
  type TafelKarteImPlatz,
} from '../../kraefte/tafel/tafelKern';
import { abschnittLagezustand } from '../../theme/statusFarben';
import { Tafel, Taste, Zahl } from '../bausteine';
import { EinheitBlock, ErwartetBlock, NichtEingeteiltBlock, type BlockLage } from './EinheitBlock';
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
  zahlen: { imEinsatz: number | null; vorOrt: number | null; staerke: string };
  lage: BlockLage;
  /** Ein Fenster zu einer Einheit ist offen: Auch dann rückt nichts. */
  halten: boolean;
}

const karteKey = (k: TafelKarteImPlatz) => k.zeile.key;
const kartePlatz = (k: TafelKarteImPlatz) => k.platz;

/** Kopfzeile und Tafel. Was andere ändern, wartet, solange hier jemand zielt oder wählt. */
export function KraefteTafel({
  frisch,
  abschnitte,
  isLadend,
  isLeer,
  erwartet,
  onEintreffen,
  eintreffenGesperrt,
  einteilenZiel,
  zahlen,
  lage,
  halten,
}: KraefteTafelProps) {
  const wurzel = useRef<HTMLDivElement>(null);
  const zufluss = useZuflussSteuerung<TafelKarteImPlatz>();
  const karten = useMemo(() => tafelKarten(frisch), [frisch]);
  const bereich = useZuflussSchleuse(zufluss, {
    zeilen: karten,
    schluessel: karteKey,
    aktiv: true,
    gruppeVon: kartePlatz,
    mitGerippe: false,
    wurzel,
    halten,
  });
  const { stand } = zufluss;
  const gehalten = useMemo(
    () => (stand.art === 'gefroren' ? halteTafel(frisch, stand.folge, stand.gruppeVon) : null),
    [frisch, stand],
  );
  const { ohne, spalten } = gehalten?.tafel ?? frisch;
  const wartend = gehalten ? gehalten.neu + gehalten.umgehaengt : 0;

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
      <div className="ll-kraefte-kopf" data-wartend={wartend > 0 ? '' : undefined}>
        <span className="ll-kraefte-zahlen">
          <Zahl wert={zahlen.imEinsatz} einheit="im Einsatz" />,{' '}
          <Zahl wert={zahlen.vorOrt} einheit="vor Ort" />
        </span>
        <span className="ll-kraefte-staerke">Stärke {zahlen.staerke}</span>
        {wartend > 0 && (
          <Taste onClick={zufluss.nachBenutzeraktion}>
            {wartend === 1 ? '1 Änderung' : `${wartend} Änderungen`} übernehmen
          </Taste>
        )}
      </div>
      {!isLeer && (
        <Tafel
          spalten={[
            {
              key: 'ohne',
              // Fehlen die Abschnitte, ist nicht bekannt, welche Einheit einen hat.
              titel:
                abschnitte === 'daten' || abschnitte === 'laden'
                  ? OHNE_ABSCHNITT_TITEL
                  : 'Einheiten',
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
