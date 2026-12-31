import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { fehlerText } from '../../api/client';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { Nummern } from './Nummern';
import { Taste } from './Taste';
import { getDruck, isGleicheStelle, rolleRueckfrageInsBild } from './rueckfrageBild';
import { useDaneben } from './useDaneben';
import './Rueckfrage.css';

interface RueckfrageProps {
  /** Beschriftung der fragenden und der ausführenden Taste: „Nord auflösen“. Nie „OK“ oder „Ja“. */
  taste: string;
  /** Die ausführende Taste, wo `taste` neben „Behalten“ nicht eindeutig wäre: „Abbrechen“. */
  tasteJa?: string;
  /** Nennt die Sache: „Abschnitt Nord auflösen?“. Eine andere Frage beginnt von vorn. */
  frage: string;
  /** Was danach gilt, auch dass es sich nicht zurücknehmen lässt. */
  folge: string;
  onJa: () => void | Promise<void>;
  /** Was die Taste sagt, solange gefragt ist, wo es nichts zu behalten gibt: „Abbrechen“. */
  zurueckText?: string;
  /** Blau gefüllt, wie an der `Taste`: erst die fragende, solange gefragt ist die ausführende. */
  haupt?: boolean;
  /** Der Grund der Sperre, sichtbar neben der Taste. Eine offene Frage lässt nur „Behalten“ zu. */
  gesperrt?: string;
  /** Sperrt nur das Ausführen, solange gefragt ist: „Folge wird geladen“. */
  jaGesperrt?: string;
  /** An derselben Sache läuft noch ein anderer Schritt: So lange lässt sich nur „Behalten“. */
  wartet?: boolean;
  /** Jedes neue Objekt fragt, als hätte jemand die Taste gedrückt, etwa aus „Mehr“. */
  auftrag?: object;
  /** Jemand fragt: der Moment, die Folge frisch zu laden. */
  onFrage?: () => void;
  /** Die Frage ist vom Schirm, gleich ob mit „Behalten“ oder nach dem Ausführen. */
  onZu?: () => void;
}

/**
 * Zweite Handlung für Unumkehrbares (Regel 16). Die Taste selbst wird zu „Behalten“ und hält ihre
 * Größe, darunter stehen Frage, Folge und die ausführende Taste. 400 ms lang nimmt beides nichts
 * an; ein Doppelklick fragt also nur.
 *
 * Die umgebende Reihe muss umbrechen (`flex-wrap`) oder ein Block sein: Die Frage steht auf eigener
 * Zeile, damit „Behalten“ nicht vom Platz rückt.
 */
export function Rueckfrage({
  taste,
  tasteJa = taste,
  frage,
  folge,
  onJa,
  zurueckText = 'Behalten',
  haupt,
  gesperrt,
  jaGesperrt,
  wartet = false,
  auftrag,
  onFrage,
  onZu,
}: RueckfrageProps) {
  const huelle = useRef<HTMLSpanElement>(null);
  const frageRef = useRef<HTMLSpanElement>(null);
  const riegel = useBestaetigungsRiegel();
  // Die gestellte Frage statt eines Ja/Nein: Rückt eine andere Sache nach, gilt sie nicht mehr.
  const [gestellt, setGestellt] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  /** Mit der Frage, zu der er gehört: Inzwischen kann eine andere dastehen. */
  const [fehler, setFehler] = useState<{ frage: string; text: string }>();
  const offen = gestellt === frage;
  const gefragtBei = useRef<ReturnType<typeof getDruck>>(null);

  // Steht eine andere Folge da, hat sie noch niemand gelesen: Auch sie beginnt mit der Sperre, und
  // sie rückt samt Bestätigung ins Bild. Unter dem Fuß einer Akte sähe man sonst nur „Behalten“.
  useLayoutEffect(() => {
    if (!offen) return;
    riegel.angefragt();
    rolleRueckfrageInsBild(
      frageRef.current!,
      huelle.current!.querySelector('button')!,
      frageRef.current!.querySelector('button')!,
    );
    // Der Riegel ist je Bild ein neuer; er zählt in einem Ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offen, folge, jaGesperrt]);

  const ask = () => {
    onFrage?.();
    riegel.angefragt();
    gefragtBei.current = getDruck();
    setFehler(undefined);
    setGestellt(frage);
  };

  /** Womit sie entstanden ist, gilt als erledigt. */
  const erledigt = useRef(auftrag);
  useEffect(() => {
    if (auftrag === erledigt.current) return;
    erledigt.current = auftrag;
    if (!auftrag) return;
    const eigene = huelle.current?.querySelector('button');
    eigene?.focus();
    if (!offen && !gesperrt && !wartet && !laeuft) ask();
    // Nur der Auftrag zählt, nicht, was sich danach ändert.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auftrag]);

  const close = () => {
    // Der Fokus geht zur Taste zurück, aber nie von einer anderen Stelle weg.
    if (huelle.current?.contains(document.activeElement))
      huelle.current.querySelector('button')?.focus();
    setGestellt(null);
    onZu?.();
  };

  const keep = () => {
    if (laeuft) return;
    setFehler(undefined);
    close();
  };

  const confirm = async () => {
    if (laeuft || riegel.gesperrt()) return;
    setFehler(undefined);
    setLaeuft(true);
    try {
      await onJa();
      close();
    } catch (e) {
      setFehler({ frage, text: fehlerText(e) });
    } finally {
      setLaeuft(false);
    }
  };

  const handleEscape = (e: KeyboardEvent) => {
    if (!offen || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    keep();
  };

  useDaneben(huelle, offen, (e) => {
    // Rollt die Frage ins Bild, liegt unter dem Finger etwas anderes: Das zweite Tippen trifft nichts.
    if (riegel.gesperrt() && isGleicheStelle(e, gefragtBei.current)) {
      e.preventDefault();
      e.stopPropagation();
    } else keep();
  });

  return (
    <span ref={huelle} className="ll-rueckfrage" onKeyDown={handleEscape}>
      <Taste
        haupt={haupt && !offen}
        laeuft={laeuft || (wartet && !offen)}
        gesperrt={offen ? undefined : gesperrt}
        onClick={offen ? keep : ask}
      >
        {offen ? (
          <span className="ll-rueckfrage-platz">
            <span aria-hidden="true">{taste}</span>
            <span>{zurueckText}</span>
          </span>
        ) : (
          taste
        )}
      </Taste>
      {offen && (
        <span ref={frageRef} className="ll-rueckfrage-frage">
          <span role="alert">
            <strong>{frage}</strong> <Nummern>{folge}</Nummern>
          </span>
          <span>
            <Taste
              haupt={haupt}
              laeuft={laeuft || wartet}
              gesperrt={gesperrt ?? jaGesperrt}
              onClick={() => void confirm()}
            >
              {tasteJa}
            </Taste>
          </span>
          {fehler && (
            <span role="alert" className="ll-rueckfrage-fehler">
              {fehler.text}
            </span>
          )}
        </span>
      )}
      {!offen && fehler && (
        <span role="alert" className="ll-rueckfrage-frage ll-rueckfrage-fehler">
          {fehler.frage} {fehler.text}
        </span>
      )}
    </span>
  );
}
