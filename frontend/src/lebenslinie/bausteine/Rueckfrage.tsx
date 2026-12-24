import { useRef, useState, type KeyboardEvent } from 'react';
import { fehlerText } from '../../api/client';
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { Taste } from './Taste';
import { useDaneben } from './useDaneben';
import './Rueckfrage.css';

interface RueckfrageProps {
  /** Beschriftung der fragenden und der ausführenden Taste: „Nord auflösen“. Nie „OK“ oder „Ja“. */
  taste: string;
  /** Nennt die Sache: „Abschnitt Nord auflösen?“. Eine andere Frage beginnt von vorn. */
  frage: string;
  /** Was danach gilt, auch dass es sich nicht zurücknehmen lässt. */
  folge: string;
  onJa: () => void | Promise<void>;
  /** Der Grund der Sperre, sichtbar neben der Taste. Eine offene Frage lässt nur „Behalten“ zu. */
  gesperrt?: string;
}

/**
 * Zweite Handlung für Unumkehrbares (Regel 16). Die Taste selbst wird zu „Behalten“ und hält ihre
 * Größe, darunter stehen Frage, Folge und die ausführende Taste. 400 ms lang nimmt beides nichts
 * an; ein Doppelklick fragt also nur.
 *
 * Die umgebende Reihe muss umbrechen (`flex-wrap`) oder ein Block sein: Die Frage steht auf eigener
 * Zeile, damit „Behalten“ nicht vom Platz rückt.
 */
export function Rueckfrage({ taste, frage, folge, onJa, gesperrt }: RueckfrageProps) {
  const huelle = useRef<HTMLSpanElement>(null);
  const riegel = useBestaetigungsRiegel();
  // Die gestellte Frage statt eines Ja/Nein: Rückt eine andere Sache nach, gilt sie nicht mehr.
  const [gestellt, setGestellt] = useState<string | null>(null);
  const [laeuft, setLaeuft] = useState(false);
  /** Mit der Frage, zu der er gehört: Inzwischen kann eine andere dastehen. */
  const [fehler, setFehler] = useState<{ frage: string; text: string }>();
  const offen = gestellt === frage;

  const ask = () => {
    riegel.angefragt();
    setFehler(undefined);
    setGestellt(frage);
  };

  const close = () => {
    // Der Fokus geht zur Taste zurück, aber nie von einer anderen Stelle weg.
    if (huelle.current?.contains(document.activeElement))
      huelle.current.querySelector('button')?.focus();
    setGestellt(null);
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

  useDaneben(huelle, offen, keep);

  return (
    <span ref={huelle} className="ll-rueckfrage" onKeyDown={handleEscape}>
      <Taste laeuft={laeuft} gesperrt={offen ? undefined : gesperrt} onClick={offen ? keep : ask}>
        {offen ? (
          <span className="ll-rueckfrage-platz">
            <span aria-hidden="true">{taste}</span>
            <span>Behalten</span>
          </span>
        ) : (
          taste
        )}
      </Taste>
      {offen && (
        <span className="ll-rueckfrage-frage">
          <span role="alert">
            <strong>{frage}</strong> {folge}
          </span>
          <span>
            <Taste laeuft={laeuft} gesperrt={gesperrt} onClick={() => void confirm()}>
              {taste}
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
