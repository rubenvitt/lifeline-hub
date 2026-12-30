import type { ComponentProps, ReactNode } from 'react';
import { staerkeText } from '../../anzeige/staerke';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { EinsatzAlarmRueckmeldungen } from '../../api/types';
import { AlarmRueckmeldungenKarte } from '../../einsatzvorschlag/DiveraZahlen';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { useZiel } from '../../kraefte/tafel/TafelZiehen';
import { ohneBelegt, type Tafel as TafelStand } from '../../kraefte/tafel/tafelKern';
import { abschnittLagezustand } from '../../theme/statusFarben';
import { Stand, Tafel, TafelZielName } from '../bausteine';
import {
  EinheitBlock,
  ErwartetBlock,
  NichtEingeteiltBlock,
  passtNichtEingeteilt,
  type BlockLage,
} from './EinheitBlock';
import { KraefteKopf } from './KraefteKopf';
import {
  gefundenJeSpalte,
  offenText,
  type offenJeSpalte,
  OHNE_KEY,
  passtText,
  umfangText,
} from './klappen';
import { abschnittId, blockId, ERWARTET_ID } from './sprungziele';
import { einheitVonBlock } from './tafelSuche';
import type { Ziel } from './verschiebeZiele';
import { BlockGerippe, OHNE_ABSCHNITT_TITEL } from './TafelGerippe';
import type { GehalteneTafel } from './useGehalteneTafel';
import type { Klappen } from './useKlappen';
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
  /** Welche Abschnitte am Handy offen stehen. */
  klappen: Klappen;
  /** Was in jedem Abschnitt offen ist; sein Kopf nennt es, auch zugeklappt. */
  offenJe: ReturnType<typeof offenJeSpalte>;
  onEintreffen: (nachforderungId: number) => void;
  eintreffenGesperrt?: string;
  einteilenZiel: string | null;
  zahlen: ComponentProps<typeof KraefteKopf>['zahlen'];
  lage: Omit<BlockLage, 'gefunden'>;
  /** Die gestellte Frage; ihr Ergebnis zählt, was die Tafel gerade zeigt. */
  frage: { ergebnis: (gezeigt: GezeigteTafel) => ReactNode; onAlle: () => void } | null;
  /** Wohin die Einheit kann, die gerade jemand zieht. */
  zugZiele: ReadonlyMap<number | null, Ziel> | null;
  suchtext: Parameters<typeof useTafelSuche>[0];
  /** Was über der Tafel steht, um den Kopf herum. Wer dort zielt, hält sie nicht an. */
  oben: (kopf: ReactNode, suche: TafelSuche) => ReactNode;
  /** Divera-Alarme des Einsatzes mit ihren Rückmeldungen, nur als Zahl (LLH-2739). */
  alarme?: readonly EinsatzAlarmRueckmeldungen[];
}

export type GezeigteTafel = Pick<GehalteneTafel, 'tafel' | 'erwartet'>;

/** Wo sich eine gezogene Einheit ablegen lässt: die Fläche um den Inhalt, erst beim Ziehen zu sehen. */
function Ablage({
  abschnittId: id,
  ziele,
}: {
  abschnittId: number | null;
  ziele: ReadonlyMap<number | null, Ziel> | null;
}) {
  const ziel = ziele?.get(id);
  const isFrei = ziel !== undefined && !ziel.grund && !ziel.tafelGrund;
  // Auch ein gesperrtes nimmt den Zug an: Sonst fiele er auf die Spalte darunter.
  const { ref, darueber } = useZiel(
    ziel ? { art: 'abschnitt', abschnittId: id } : null,
    [ziel?.text, ziel?.grund ?? ziel?.tafelGrund].filter(Boolean).join(', '),
  );
  return (
    <div
      ref={ref}
      className="ll-ablage"
      data-frei={isFrei ? '' : undefined}
      data-darueber={isFrei ? darueber : undefined}
    />
  );
}

/** Die Tafel und was über ihr steht. Was andere ändern, wartet, solange hier jemand zielt oder wählt. */
export function KraefteTafel({
  gehalten,
  abschnitte,
  isLadend,
  isLeer,
  klappen,
  offenJe,
  onEintreffen,
  eintreffenGesperrt,
  einteilenZiel,
  zahlen,
  lage: lageOhneSuche,
  frage,
  zugZiele,
  suchtext,
  oben,
  alarme = [],
}: KraefteTafelProps) {
  const { tafel, erwartet, wartend, uebernehmen, wurzel, bereich } = gehalten;
  const { ohne, spalten } = tafel;
  // Gesucht wird in dem, was dasteht: „1 von 1“ ohne Block fände niemand.
  // Enter in der Suche öffnet den gezeigten Treffer wie ein Druck auf seinen Namen.
  const openTreffer = (key: string) => {
    const einheit = einheitVonBlock(tafel, key);
    // Wer gerade eine Einheit verschiebt, wählt Ziele, er öffnet nichts.
    if (einheit !== null) return lageOhneSuche.zielwahl || lageOhneSuche.onOpen(einheit);
    const kommt = erwartet.find((z) => z.schluessel === key);
    if (kommt && !eintreffenGesperrt) return onEintreffen(kommt.nachforderung.id);
    // Was nichts öffnet, bekommt den Fokus: „Einteilen“, oder die Taste mit ihrem Grund.
    document.getElementById(blockId(key))?.querySelector<HTMLElement>('a[href], button')?.focus();
  };
  const suche = useTafelSuche(suchtext, tafel, erwartet, klappen.showSuche, openTreffer);
  const lage: BlockLage = { ...lageOhneSuche, gefunden: isLadend ? null : suche.gefunden };

  const { zielwahl } = lage;
  /** Der Kopf eines Abschnitts als Ziel der Einheit, die gerade jemand verschiebt. */
  const zielVon = (id: number | null) => {
    const ziel = zielwahl?.ziele.abschnitte.get(id);
    return zielwahl && ziel
      ? {
          onWahl: () => zielwahl.onZiel(ziel.schritt),
          gesperrt: ziel.grund ?? ziel.tafelGrund,
          laeuft: zielwahl.laeuft,
        }
      : undefined;
  };

  const gefundenJe = lage.gefunden && gefundenJeSpalte(tafel, lage.gefunden.namen.keys());
  const kurz = (key: string, einheiten: number, kommend = 0) => {
    const umfang = umfangText(einheiten, kommend);
    const eigene = key === OHNE_KEY ? ohne.nichtEingeteilt : null;
    if (umfang === '' && !eigene) return { umfang };
    const stand = offenText(offenJe.get(key));
    const { treffer } = lage;
    const gefunden = klappen.offen.has(key) ? undefined : gefundenJe?.get(key);
    return {
      umfang,
      stand: (stand || treffer || gefunden !== undefined) && (
        <>
          {gefunden !== undefined && <strong>{gefunden} gefunden</strong>}
          {/* Auch zugeklappt sagt jeder Kopf, was die Frage dort trifft. */}
          {treffer && (
            <strong>
              {passtText(tafel, key, treffer, !!eigene && passtNichtEingeteilt(eigene, treffer))}
            </strong>
          )}
          {stand && <Stand art={stand.art}>{stand.text}</Stand>}
        </>
      ),
    };
  };

  const summe = (s: TafelStand['ohne']['staerke'], isBelegt: boolean) =>
    isLadend || !lage.isStaerkeBekannt ? '—' : isBelegt ? staerkeText(s) : 'keine';
  const liste = (zeilen: readonly RasterZeile[], isVoll: boolean) =>
    zeilen.map((z) => <EinheitBlock key={z.key} zeile={z} lage={lage} isVoll={isVoll} />);

  const ohneEinheiten = [...ohne.nichtUebernommen, ...ohne.karten];
  const isOhneBelegt = ohneBelegt(ohne, erwartet.length + alarme.length);
  const renderOhne = () => (
    <>
      <Ablage abschnittId={null} ziele={zugZiele} />
      {(ohneEinheiten.length > 0 || ohne.nichtEingeteilt) && (
        <ul className="ll-einheiten">
          {liste(ohneEinheiten, ohneEinheiten.length >= VOLL_AB)}
          {ohne.nichtEingeteilt && (
            <NichtEingeteiltBlock zeile={ohne.nichtEingeteilt} lage={lage} ziel={einteilenZiel} />
          )}
        </ul>
      )}
      {erwartet.length + alarme.length > 0 && (
        <ul id={ERWARTET_ID} className="ll-einheiten ll-erwartete">
          {alarme.map((a) => (
            <li
              key={`alarm-${a.vorschlag_id}`}
              className="ll-erwartet"
              data-lfh="ll-erwartet-alarm"
            >
              <AlarmRueckmeldungenKarte eintrag={a} />
            </li>
          ))}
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
    return spalte.gruppen.map((g) => {
      const ziel = zielVon(g.abschnittId);
      return (
        <div
          key={g.key}
          id={g.tiefe > 0 ? abschnittId(g.abschnittId) : undefined}
          className={g.tiefe > 0 ? 'll-gruppe' : undefined}
        >
          <Ablage abschnittId={g.abschnittId} ziele={zugZiele} />
          {g.tiefe > 0 && (
            <h4
              className="ll-unterabschnitt"
              data-ziel={ziel && !ziel.gesperrt && !ziel.laeuft ? '' : undefined}
            >
              <TafelZielName titel={g.name} ziel={ziel} />
              {g.lagezustand && (
                <span className="ll-tafel-lage"> {abschnittLagezustand[g.lagezustand].label}</span>
              )}
              {ziel?.gesperrt && <span className="ll-tafel-lage"> {ziel.gesperrt}</span>}
            </h4>
          )}
          {g.karten.length > 0 && <ul className="ll-einheiten">{liste(g.karten, isVoll)}</ul>}
        </div>
      );
    });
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
                key: isLadend ? 'laedt' : OHNE_KEY,
                // Fehlen die Abschnitte, ist nicht bekannt, welche Einheit einen hat.
                titel: abschnitte === 'daten' || isLadend ? OHNE_ABSCHNITT_TITEL : 'Einheiten',
                summe: summe(ohne.staerke, ohneEinheiten.length > 0 || !!ohne.nichtEingeteilt),
                leer: !isLadend && !isOhneBelegt,
                ziel: isLadend ? undefined : zielVon(null),
                kurz: isLadend ? undefined : kurz(OHNE_KEY, ohneEinheiten.length, erwartet.length),
              },
              ...spalten.map((s) => ({
                key: s.key,
                titel: s.name,
                summe: summe(s.staerke, s.einheiten > 0),
                lage: s.lagezustand ? abschnittLagezustand[s.lagezustand].label : undefined,
                leer: !isLadend && s.einheiten === 0,
                ziel: s.abschnittId === null ? undefined : zielVon(s.abschnittId),
                id: s.abschnittId === null ? undefined : abschnittId(s.abschnittId),
                kurz: isLadend ? undefined : kurz(s.key, s.einheiten),
              })),
            ]}
            klappen={isLadend ? undefined : { offen: klappen.offen, onUmschalten: klappen.toggle }}
            block={(key) =>
              isLadend ? <BlockGerippe /> : key === OHNE_KEY ? renderOhne() : renderSpalte(key)
            }
          />
        )}
      </div>
    </div>
  );
}
