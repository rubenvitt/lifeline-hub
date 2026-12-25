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
import { AkteEntwurfContext } from './akteEntwurf';
import { Feld } from './Feld';
import { useIsLetzteEingabe } from './letzteEingabe';
import { Taste } from './Taste';
import { Wahl } from './Wahl';
import './Angabe.css';

interface FremderStand {
  /** Der Wert, der jetzt gilt. */
  wert: string | null;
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
  /** Der Grund der Sperre, sichtbar am Wert. */
  gesperrt?: string;
  /**
   * `gesehen` ist der Wert, den die Person vor Augen hatte: beim Öffnen, nach einem Konflikt der
   * fremde. Lehnt mit {@link AngabeKonflikt} oder dem Fehler der Anfrage ab.
   */
  onUebernehmen: (neu: string | null, gesehen: string | null) => Promise<void>;
  /** Feste Möglichkeiten; eine gilt mit dem Antippen (Regel 14). */
  optionen?: readonly { wert: string; text: string; gesperrt?: string }[];
}

interface Eingabe {
  entwurf: string;
  gesehen: string | null;
  fehler?: string;
  isKonflikt?: boolean;
  laeuft?: boolean;
}

const OHNE_ANGABE = 'ohne Angabe';

function konfliktText({ von, um }: FremderStand, wert: string): string {
  const teile = [von && `von ${von}`, um && `um ${um}`].filter(Boolean).join(' ');
  const satz = `${teile || 'inzwischen'} geändert: ${wert}`;
  return satz[0].toUpperCase() + satz.slice(1);
}

/**
 * Ein Wert, am Ort lesbar und änderbar (Regeln 14 und 15). Text gilt mit „Übernehmen“ oder Enter,
 * eine Wahl mit dem Antippen. Verlassen, Tab und Klick daneben übernehmen nie, Esc stellt den alten
 * Wert zurück. Eine Ablehnung steht am Feld, das Getippte bleibt.
 */
export function Angabe({ name, wert, gesperrt, onUebernehmen, optionen }: AngabeProps) {
  const id = useId();
  const huelle = useRef<HTMLDivElement>(null);
  const riegel = useBestaetigungsRiegel();
  const [eingabe, setEingabe] = useState<Eingabe | null>(null);
  // Ein gesperrtes Feld bleibt offen, damit das Getippte bleibt; an einer Wahl ist nichts getippt.
  const offen = eingabe !== null && !(gesperrt && optionen);
  const warOffen = useRef(offen);
  // Gesperrt lässt sie sich nicht übernehmen; dann gehört die gefüllte Taste einer anderen.
  const isBegonnen = offen && !optionen && !gesperrt && eingabe.entwurf !== (eingabe.gesehen ?? '');
  // Auch eine Wahl, die noch läuft oder abgelehnt wurde: Schlösse die Akte ganz, fiele es keinem auf.
  // Ohne Aufräumen, denn auch das Verbergen der Akte räumte auf.
  const isOffengeblieben = eingabe !== null && eingabe.entwurf !== (eingabe.gesehen ?? '');
  const akte = use(AkteEntwurfContext);
  useEffect(() => akte?.melde(id, isOffengeblieben), [akte, id, isOffengeblieben]);
  const isLetzte = useIsLetzteEingabe(isBegonnen ? eingabe.entwurf : null);

  useLayoutEffect(() => {
    if (offen === warOffen.current) return;
    warOffen.current = offen;
    const ziel = offen ? 'input, textarea, [role="radio"][tabindex="0"]' : '.ll-angabe-wert';
    // Nur wenn der Fokus mit dem Umbau verloren ging, nie von einer anderen Stelle weg.
    if (document.activeElement === document.body)
      huelle.current?.querySelector<HTMLElement>(ziel)?.focus();
  }, [offen]);

  const textOf = (w: string | null) =>
    w ? (optionen?.find((o) => o.wert === w)?.text ?? w) : undefined;

  const open = () => {
    if (gesperrt) return;
    // Der zweite Klick eines Doppelklicks träfe sonst eine Möglichkeit.
    if (optionen) riegel.angefragt();
    setEingabe({ entwurf: wert ?? '', gesehen: wert });
  };

  const close = () => {
    if (!eingabe?.laeuft) setEingabe(null);
  };

  const send = async (entwurf: string) => {
    if (!eingabe || eingabe.laeuft || gesperrt || riegel.gesperrt()) return;
    const neu = entwurf.trim() === '' ? null : entwurf;
    if ((neu ?? '') === (eingabe.gesehen ?? '')) {
      close();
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
            fehler: fremd ? konfliktText(fremd, textOf(fremd.wert) ?? OHNE_ANGABE) : fehlerText(e),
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
      <div ref={huelle} className="ll-angabe-offen" onKeyDown={handleEscape}>
        {/* Die Angabe meldet selbst: Übernommen oder abgebrochen hält sie die Akte nicht mehr. */}
        <AkteEntwurfContext value={null}>
          {optionen ? (
            <>
              <Wahl
                name={name}
                wert={eingabe.laeuft ? eingabe.entwurf : eingabe.gesehen}
                optionen={optionen}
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
              fehler={eingabe.fehler}
            />
          )}
        </AkteEntwurfContext>
        <div className="ll-angabe-tasten">
          {!optionen && (
            <Taste
              haupt={isLetzte}
              gesperrt={gesperrt}
              laeuft={eingabe.laeuft}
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
    <div ref={huelle} className="ll-angabe">
      <span id={`${id}-name`} className="ll-angabe-name">
        {name}
      </span>
      <span className="ll-angabe-platz">
        <button
          type="button"
          className="ll-angabe-wert"
          aria-labelledby={`${id}-name ${id}-wert`}
          aria-disabled={gesperrt ? true : undefined}
          aria-describedby={gesperrt ? `${id}-grund` : undefined}
          onClick={open}
        >
          {gesperrt && <IconSchloss />}
          <span id={`${id}-wert`}>{textOf(wert) ?? (gesperrt ? OHNE_ANGABE : 'eintragen')}</span>
        </button>
        {gesperrt && (
          <span id={`${id}-grund`} className="ll-angabe-grund">
            {gesperrt}
          </span>
        )}
      </span>
    </div>
  );
}
