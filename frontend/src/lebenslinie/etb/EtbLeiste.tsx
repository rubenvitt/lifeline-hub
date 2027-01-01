import {
  Children,
  useCallback,
  useEffect,
  useId,
  useRef,
  type ComponentProps,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { useTastaturEbene } from '../../command-palette/CommandPaletteProvider';
import { useRahmenObenQuelle } from '../../components/rahmenOben';
import { useViewport } from '../../components/useViewport';
import { Aufklapper, Feld } from '../bausteine';
import { useHinweisOrt } from '../rahmen/PlatzContext';
import { AnsichtWahl, Eingrenzen } from './EtbFilter';
import { useUmstaende } from '../rahmen/useUmstaende';
import type { EtbAdresse } from './useEtbAdresse';
import './EtbLeiste.css';

interface EtbLeisteProps
  extends
    Omit<ComponentProps<typeof AnsichtWahl>, 'onFilter'>,
    Omit<ComponentProps<typeof Eingrenzen>, 'onFilter' | 'filter'> {
  adresse: Pick<EtbAdresse, 'change' | 'suche'>;
  onAufheben: () => void;
  /** Die Fläche liegt über dem Strom: Er ist so lange `inert`, sonst träfe ein Druck daneben eine Zeile. */
  isOffen: boolean;
  onOffen: (isOffen: boolean) => void;
  /** „7 von 44“, wenn ein Filter gilt. */
  zahl: string | null;
  /** Von wann das Gezeigte ist, wenn nicht von jetzt. */
  stand: string | null;
  /** Sätze über den Strom, etwa von wann er ist. */
  saetze: ReactNode;
  /**
   * Zeilen mit einer Taste, die wichtigste zuerst; die mit dem Schlüssel `filter` nennt, was gesetzt
   * ist. `nach` ruft, wessen Taste mit dem Druck verschwindet.
   */
  hinweise: (nach: () => void) => (ReactElement | false | '' | null)[];
}

/**
 * Suche und Filter über dem Strom. Er beginnt an seinem Ende, darum klebt sie unter dem Kopf des
 * Rahmens. Quer am Handy steht sie in dessen Zeile neben dem Titel, sonst bliebe keine Zeile im Bild;
 * die Hinweise stehen dort in der Fläche. Am Rechner stehen Art und Reihenfolge ohne Umweg da,
 * sonst höchstens zwei Hinweise und der Rest in der Fläche: Der Strom beginnt höchstens bei 300 px.
 * Mit Handschuh ist jede Taste höher: Dort steht die Auswahl auf jedem Schirm in der Fläche, und
 * darüber ein Hinweis. Ab dem Tablet steht immer da, welcher Filter gesetzt ist.
 */
export function EtbLeiste({
  adresse: { suche, change },
  onAufheben,
  isOffen,
  onOffen: setIsOffen,
  zahl,
  stand,
  saetze,
  hinweise,
  bezug,
  einheiten,
  onOrdnung,
  ...ansicht
}: EtbLeisteProps) {
  const id = useId();
  const taste = useRef<HTMLButtonElement>(null);
  const wurzel = useRef<HTMLDivElement | null>(null);
  const { hand } = useUmstaende();
  const { abBreite, istSchmal } = useViewport();
  const isBreit = abBreite('xl') && hand !== 'handschuh';
  const ort = useHinweisOrt(isOffen);
  const messe = useRahmenObenQuelle<HTMLDivElement>(ort === null, 'seitenkopf');
  const setWurzel = useCallback(
    (el: HTMLDivElement | null) => {
      wurzel.current = el;
      messe(el);
    },
    [messe],
  );

  useTastaturEbene({
    name: 'ETB-Filter',
    wurzel,
    aktionen: { 'filter-zuruecksetzen': onAufheben },
  });

  const close = () => {
    setIsOffen(false);
    taste.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (!isOffen) return;
    const listener = (e: PointerEvent) => {
      if (!wurzel.current?.contains(e.target as Node)) setIsOffen(false);
    };
    document.addEventListener('pointerdown', listener);
    return () => document.removeEventListener('pointerdown', listener);
  }, [isOffen, setIsOffen]);
  const handleKeyDown = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !isOffen) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };

  const wahl = (
    <AnsichtWahl
      {...ansicht}
      onFilter={(teil) => {
        change(teil);
        if (isOffen) close();
      }}
      onOrdnung={(neu) => {
        onOrdnung(neu);
        if (isOffen) close();
      }}
    />
  );
  const isQuer = ort !== null;
  const zeilen = hinweise(close).filter((z) => !!z);
  const bisFilter = istSchmal ? 0 : zeilen.findIndex((z) => z.key === 'filter') + 1;
  const hoechstens = (hand === 'handschuh' ? 1 : 2) - (Children.toArray(saetze).length > 0 ? 1 : 0);
  const imBlick = isQuer ? 0 : isBreit ? zeilen.length : Math.max(hoechstens, bisFilter);
  const oben = (
    <div className="ll-etb-hinweise">
      {saetze}
      {zeilen.slice(0, imBlick)}
    </div>
  );
  const text = isBreit ? 'Zeitraum, Einheit' : 'Filter';
  const leiste = (
    <div
      ref={setWurzel}
      className="ll-etb-leiste"
      data-lfh={isQuer ? undefined : 'seitenkopf'}
      data-quer={isQuer ? '' : undefined}
      onKeyDown={handleKeyDown}
    >
      <div className="ll-etb-reihe">
        <Feld name="Suche" beispiel="Text, Von, An" ohneEntwurf {...suche} />
        {isBreit && !isQuer && wahl}
        {isQuer && stand && <p>{stand}</p>}
        <Aufklapper
          ref={taste}
          offen={isOffen}
          flaeche={id}
          onUmschalten={() => setIsOffen(!isOffen)}
        >
          {isQuer && zahl ? `${text}: ${zahl}` : text}
        </Aufklapper>
        {!isQuer && oben}
      </div>
      <div id={id} className="ll-etb-flaeche" hidden={!isOffen}>
        {isOffen && (
          <div>
            {isQuer && oben}
            {zeilen.length > imBlick && (
              <div className="ll-etb-hinweise">{zeilen.slice(imBlick)}</div>
            )}
            {(!isBreit || isQuer) && wahl}
            <Eingrenzen
              filter={ansicht.filter}
              bezug={bezug}
              einheiten={einheiten}
              onFilter={(teil) => {
                change(teil);
                close();
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
  return isQuer ? createPortal(leiste, ort) : leiste;
}
