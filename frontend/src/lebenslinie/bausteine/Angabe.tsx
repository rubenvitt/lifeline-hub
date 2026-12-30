import {
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { fehlerText } from '../../api/client';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { IconSchloss } from '../../icons';
import { AkteEntwurfContext, WIRD_GESPEICHERT } from './akteEntwurf';
import { Feld } from './Feld';
import { useIsLetzteEingabe } from './letzteEingabe';
import { Nummern } from './Nummern';
import { Taste } from './Taste';
import { Wahl } from './Wahl';
import './Angabe.css';

interface FremderStand {
  /** Der Wert, der jetzt gilt. */
  wert: string | null;
  /** Was statt des Werts dasteht, wenn nicht er sich geändert hat, sondern wozu er gehört. */
  text?: string;
  /** Wer ihn gesetzt hat, soweit bekannt. */
  von?: string;
  /** Uhrzeit, fertig für die Anzeige: „1412“. */
  um?: string;
}

/**
 * Damit lehnt `onUebernehmen` ab, wenn ein anderer die Angabe inzwischen geändert hat (409,
 * `isVeraltet` in `api/client.ts`). Der Server nennt nur den Konflikt; den Stand liest der Aufrufer
 * frisch, wie `components/useFeldKonflikt.tsx`.
 */
export class AngabeKonflikt extends Error {
  readonly stand: FremderStand;

  constructor(stand: FremderStand) {
    super('Inzwischen geändert');
    this.name = 'AngabeKonflikt';
    this.stand = stand;
  }
}

interface AngabeProps {
  name: string;
  /** Der geltende Wert; `null`, wenn nichts eingetragen ist. Mit `optionen` deren `wert`. */
  wert: string | null;
  /** Was geschlossen statt des Werts dasteht, wenn die Zeile mehr sagt als ihn. */
  anzeige?: string;
  /** Der Grund der Sperre, sichtbar am Wert. */
  gesperrt?: string;
  /**
   * Die Akte speichert gerade: Offen wie geschlossen nimmt sie nichts an, bleibt aber stehen. Sichtbar
   * sagt es die Speichertaste (`laeuftText`); hier nennt es nur das Vorlesen.
   */
  laeuft?: boolean;
  /**
   * `gesehen` ist der Wert, den die Person vor Augen hatte: beim Öffnen, nach einem Konflikt der
   * fremde. Lehnt mit {@link AngabeKonflikt} oder dem Fehler der Anfrage ab.
   */
  onUebernehmen: (neu: string | null, gesehen: string | null) => Promise<void>;
  /** Feste Möglichkeiten; eine gilt mit dem Antippen (Regel 14). */
  optionen?: readonly { wert: string; text: string; gesperrt?: string }[];
  /** Text mit Absätzen: Dann bricht Enter um, Strg+Enter übernimmt. */
  mehrzeilig?: boolean;
  /** Warum das Getippte nicht gilt und was hilft; dann geht nichts hinaus. */
  pruefe?: (neu: string | null) => string | undefined;
  /** Eine leise Zeile dazu: „Wird gerade bearbeitet von Meyer“. */
  hinweis?: string;
  /** Beginnt offen, wo ein Druck davor schon sagte, was eingetragen wird. */
  gleichOffen?: boolean;
  /** Jemand beginnt oder beendet das Ändern. */
  onOffen?: (isOffen: boolean) => void;
  /**
   * Zählt hoch, wenn der letzte Versuch überholt ist, etwa weil der Schritt davor zurückgenommen wurde:
   * An einer Wahl geht dann die Ablehnung samt den Möglichkeiten. Was läuft, bleibt.
   */
  ueberholt?: number;
}

interface Eingabe {
  entwurf: string;
  gesehen: string | null;
  fehler?: string;
  isKonflikt?: boolean;
  laeuft?: boolean;
}

const OHNE_ANGABE = 'ohne Angabe';

/** „Von Meyer um 1412 geändert: Nord“ */
export function konfliktText({ von, um }: Pick<FremderStand, 'von' | 'um'>, wert: string): string {
  const teile = [von && `von ${von}`, um && `um ${um}`].filter(Boolean).join(' ');
  const satz = `${teile || 'inzwischen'} geändert: ${wert}`;
  return satz[0].toUpperCase() + satz.slice(1);
}

/**
 * Ein Wert, am Ort lesbar und änderbar (Regeln 14 und 15). Text gilt mit „Übernehmen“ oder Enter,
 * eine Wahl mit dem Antippen. Verlassen, Tab und Klick daneben übernehmen nie, Esc stellt den alten
 * Wert zurück. Eine Ablehnung steht am Feld, das Getippte bleibt.
 */
export function Angabe({
  name,
  wert,
  anzeige,
  gesperrt,
  laeuft = false,
  onUebernehmen,
  optionen,
  mehrzeilig,
  pruefe,
  hinweis,
  gleichOffen,
  onOffen,
  ueberholt = 0,
}: AngabeProps) {
  const id = useId();
  const huelle = useRef<HTMLDivElement>(null);
  const riegel = useBestaetigungsRiegel();
  const [eingabe, setEingabe] = useState<Eingabe | null>(
    gleichOffen ? { entwurf: wert ?? '', gesehen: wert } : null,
  );
  const [warUeberholt, setWarUeberholt] = useState(ueberholt);
  if (warUeberholt !== ueberholt) {
    setWarUeberholt(ueberholt);
    if (optionen && eingabe?.fehler) setEingabe(null);
  }
  // Ein gesperrtes Feld bleibt offen, damit das Getippte bleibt; an einer Wahl ist nichts getippt.
  const offen = eingabe !== null && !(gesperrt && optionen);
  const warOffen = useRef(false);
  // Gesperrt lässt sie sich nicht übernehmen; dann gehört die gefüllte Taste einer anderen.
  const isZu = laeuft || Boolean(gesperrt);
  const isBegonnen = offen && !optionen && !isZu && eingabe.entwurf !== (eingabe.gesehen ?? '');
  // Auch eine Wahl, die noch läuft oder abgelehnt wurde: Schlösse die Akte ganz, fiele es keinem auf.
  // Jede Änderung zählt neu: „Bleiben“ nach dem Speichern lässt die Angabe offen, für die Akte ist sie
  // da erledigt. Ohne Aufräumen, denn auch das Verbergen der Akte räumte auf.
  const isOffengeblieben = eingabe !== null && eingabe.entwurf !== (eingabe.gesehen ?? '');
  const akte = use(AkteEntwurfContext);
  const entwurf = eingabe?.entwurf;
  useEffect(() => akte?.melde(id, isOffengeblieben), [akte, id, isOffengeblieben, entwurf]);
  const isLetzte = useIsLetzteEingabe(isBegonnen ? eingabe.entwurf : null);

  useLayoutEffect(() => {
    if (offen === warOffen.current) return;
    warOffen.current = offen;
    onOffen?.(offen);
    const ziel = offen ? 'input, textarea, [role="radio"][tabindex="0"]' : '.ll-angabe-wert';
    // Nur wenn der Fokus mit dem Umbau verloren ging, nie von einer anderen Stelle weg.
    if (document.activeElement === document.body)
      huelle.current?.querySelector<HTMLElement>(ziel)?.focus();
    // Der Fokus holt nur das Feld ins Bild, nicht die Tasten darunter.
    if (offen) huelle.current?.scrollIntoView?.({ block: 'nearest' });
  }, [offen, onOffen]);

  // Sie steht unter allen Möglichkeiten, am Handy also oft unter dem Rand.
  useLayoutEffect(() => {
    if (eingabe?.fehler)
      huelle.current?.querySelector('[role="alert"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [eingabe?.fehler]);

  const textOf = (w: string | null) =>
    w ? (optionen?.find((o) => o.wert === w)?.text ?? w) : undefined;

  const open = () => {
    if (isZu) return;
    // Der zweite Klick eines Doppelklicks träfe sonst eine Möglichkeit.
    if (optionen) riegel.angefragt();
    setEingabe({ entwurf: wert ?? '', gesehen: wert });
  };

  const close = () => {
    if (!eingabe?.laeuft) setEingabe(null);
  };

  const send = async (entwurf: string) => {
    if (!eingabe || eingabe.laeuft || isZu || riegel.gesperrt()) return;
    const neu = entwurf.trim() === '' ? null : entwurf;
    if ((neu ?? '') === (eingabe.gesehen ?? '')) {
      close();
      return;
    }
    const fehler = pruefe?.(neu);
    if (fehler) {
      setEingabe({ entwurf, gesehen: eingabe.gesehen, fehler });
      return;
    }
    setEingabe({ entwurf, gesehen: eingabe.gesehen, laeuft: true });
    try {
      await onUebernehmen(neu, eingabe.gesehen);
      // Wer inzwischen weitergetippt hat, behält sein Feld.
      setEingabe((e) => (e && e.entwurf !== entwurf ? { entwurf: e.entwurf, gesehen: neu } : null));
    } catch (e) {
      const fremd = e instanceof AngabeKonflikt ? e.stand : undefined;
      // Ein zweites Enter überschriebe sonst den fremden Wert, bevor ihn jemand gelesen hat.
      riegel.angefragt();
      setEingabe(
        (alt) =>
          alt && {
            entwurf: alt.entwurf,
            gesehen: fremd ? fremd.wert : alt.gesehen,
            fehler: fremd
              ? konfliktText(fremd, fremd.text ?? textOf(fremd.wert) ?? OHNE_ANGABE)
              : fehlerText(e),
            isKonflikt: fremd !== undefined,
          },
      );
    }
  };

  const handleEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };

  if (offen) {
    return (
      <div ref={huelle} className="ll-angabe-offen" data-angabe={name} onKeyDown={handleEscape}>
        {/* Die Angabe meldet selbst: Übernommen oder abgebrochen hält sie die Akte nicht mehr. */}
        <AkteEntwurfContext value={null}>
          {optionen ? (
            <>
              <Wahl
                name={name}
                wert={eingabe.laeuft ? eingabe.entwurf : eingabe.gesehen}
                optionen={optionen}
                folge={hinweis}
                laeuft={laeuft}
                onWahl={(neu) => void send(neu)}
              />
              {eingabe.fehler && (
                <span role="alert" className="ll-angabe-fehler">
                  {eingabe.fehler}
                </span>
              )}
            </>
          ) : (
            <Feld
              name={name}
              wert={eingabe.entwurf}
              onWert={(entwurf) => setEingabe((e) => e && { ...e, entwurf })}
              onUebernehmen={() => void send(eingabe.entwurf)}
              gesperrt={gesperrt}
              grundDaneben
              laeuft={laeuft}
              fehler={eingabe.fehler}
              hinweis={hinweis ? `${id}-hinweis` : undefined}
              mehrzeilig={mehrzeilig}
            />
          )}
        </AkteEntwurfContext>
        {hinweis && !optionen && (
          <span id={`${id}-hinweis`} className="ll-angabe-grund">
            {hinweis}
          </span>
        )}
        <div className="ll-angabe-tasten">
          {!optionen && (
            <Taste
              haupt={isLetzte}
              gesperrt={gesperrt}
              laeuft={laeuft || eingabe.laeuft}
              onClick={() => void send(eingabe.entwurf)}
            >
              {eingabe.isKonflikt ? 'Trotzdem übernehmen' : 'Übernehmen'}
            </Taste>
          )}
          <Taste laeuft={eingabe.laeuft} onClick={close}>
            Abbrechen
          </Taste>
        </div>
      </div>
    );
  }

  return (
    <div ref={huelle} className="ll-angabe" data-angabe={name}>
      <span id={`${id}-name`} className="ll-angabe-name">
        <Nummern>{name}</Nummern>
      </span>
      <span className="ll-angabe-platz">
        <button
          type="button"
          className="ll-angabe-wert"
          aria-labelledby={`${id}-name ${id}-wert`}
          aria-disabled={isZu ? true : undefined}
          aria-describedby={
            [isZu && `${id}-grund`, hinweis && `${id}-hinweis`].filter(Boolean).join(' ') ||
            undefined
          }
          onClick={open}
        >
          {gesperrt && <IconSchloss />}
          <span id={`${id}-wert`}>
            {anzeige ?? textOf(wert) ?? (gesperrt ? OHNE_ANGABE : 'eintragen')}
          </span>
        </button>
        {isZu && (
          <span id={`${id}-grund`} className="ll-angabe-grund" hidden={!gesperrt}>
            {gesperrt || WIRD_GESPEICHERT}
          </span>
        )}
        {hinweis && (
          <span id={`${id}-hinweis`} className="ll-angabe-grund">
            {hinweis}
          </span>
        )}
      </span>
    </div>
  );
}
