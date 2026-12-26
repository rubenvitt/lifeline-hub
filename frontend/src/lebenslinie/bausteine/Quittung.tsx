import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { fehlerText } from '../../api/client';
import { Taste } from './Taste';
import './Quittung.css';

/** So lange steht eine Quittung (Spec, Abschnitt 6). Am Eintrag bleibt der Rückweg länger. */
const QUITTUNG_MS = 10_000;

interface QuittungAngaben {
  /** Was geschah: „Sanitätsgruppe 2 nach Nord verschoben“. */
  text: string;
  /** Nur, wenn der Server den Rückweg annimmt. Lehnt mit dem Fehler der Anfrage ab. */
  zuruecknehmen?: () => Promise<void>;
}

interface Stand extends QuittungAngaben {
  phase: 'steht' | 'laeuft' | 'gescheitert' | 'zurueckgenommen';
  /** Warum das Zurücknehmen scheiterte. */
  grund?: string;
}

const MeldeContext = createContext<((quittung: QuittungAngaben) => void) | null>(null);
const StandContext = createContext<{
  stand: Stand | null;
  close: () => void;
  retract: () => void;
} | null>(null);

/** Hält die eine Quittung. Gezeigt wird sie am {@link QuittungPlatz} darin. */
export function QuittungProvider({ children }: { children: ReactNode }) {
  const [stand, setStand] = useState<Stand | null>(null);

  useEffect(() => {
    // Ein laufendes Zurücknehmen und sein Scheitern verschwinden nicht von selbst (Regel 17).
    if (stand?.phase !== 'steht' && stand?.phase !== 'zurueckgenommen') return;
    const timer = setTimeout(() => setStand(null), QUITTUNG_MS);
    return () => clearTimeout(timer);
  }, [stand]);

  const melde = useCallback(
    (quittung: QuittungAngaben) => setStand({ ...quittung, phase: 'steht' }),
    [],
  );

  const retract = async () => {
    if (!stand?.zuruecknehmen || stand.phase === 'laeuft') return;
    const { text, zuruecknehmen } = stand;
    const laufend: Stand = { text, zuruecknehmen, phase: 'laeuft' };
    setStand(laufend);
    try {
      await zuruecknehmen();
      // Eine neuere Quittung bleibt stehen.
      setStand((jetzt) => (jetzt === laufend ? { text, phase: 'zurueckgenommen' } : jetzt));
    } catch (e) {
      setStand({ text, zuruecknehmen, phase: 'gescheitert', grund: fehlerText(e) });
    }
  };

  return (
    <MeldeContext value={melde}>
      <StandContext value={{ stand, close: () => setStand(null), retract: () => void retract() }}>
        {children}
      </StandContext>
    </MeldeContext>
  );
}

/** Meldet, was geschah. Eine zweite Quittung ersetzt die erste. */
export function useQuittung(): (quittung: QuittungAngaben) => void {
  const melde = useContext(MeldeContext);
  if (!melde) throw new Error('useQuittung muss innerhalb von <QuittungProvider> verwendet werden');
  return melde;
}

/**
 * Für die Zeile, über der die Quittung liegt: Wer dort weiterschreibt, schiebt sie weg. `null` ohne
 * Quittung und solange ein Zurücknehmen läuft oder gescheitert ist, denn das bleibt stehen.
 */
export function useDismissQuittung(): (() => void) | null {
  const kontext = useContext(StandContext);
  if (!kontext)
    throw new Error('useDismissQuittung muss innerhalb von <QuittungProvider> verwendet werden');
  const phase = kontext.stand?.phase;
  return phase === 'steht' || phase === 'zurueckgenommen' ? kontext.close : null;
}

/** Die eine Stelle, an der die Quittung steht; ohne Quittung nimmt sie keinen Platz. */
export function QuittungPlatz() {
  const kontext = useContext(StandContext);
  if (!kontext) throw new Error('QuittungPlatz muss innerhalb von <QuittungProvider> stehen');
  const { stand, close, retract } = kontext;
  /** Woher der Fokus kam; dorthin geht er zurück, wenn die Taste unter ihm verschwindet. */
  const herkunft = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (document.activeElement !== document.body) return;
    herkunft.current?.focus({ preventScroll: true });
    herkunft.current = null;
  }, [stand]);

  return (
    <div
      className="ll-quittung"
      data-leer={stand ? undefined : ''}
      onFocus={(e) => {
        // Ohne `relatedTarget` kommt er aus einem anderen Fenster zurück oder aus dem Leeren.
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          herkunft.current = e.relatedTarget as HTMLElement;
      }}
      onBlur={(e) => {
        // Geht er in ein anderes Fenster, bleibt das Ziel `activeElement`. Verschwindet die Taste
        // unter ihm, meldet React kein `blur`.
        const isVerlassen = e.relatedTarget
          ? !e.currentTarget.contains(e.relatedTarget)
          : document.activeElement !== e.target;
        if (isVerlassen) herkunft.current = null;
      }}
    >
      <span role="status" aria-label="Quittung" className="ll-quittung-text">
        {stand &&
          (stand.phase === 'zurueckgenommen' ? `Zurückgenommen: ${stand.text}` : stand.text)}
      </span>
      {stand?.phase === 'gescheitert' && (
        <span role="alert" className="ll-quittung-text">
          Nicht zurückgenommen: {stand.grund}
        </span>
      )}
      {stand?.zuruecknehmen && (
        <Taste laeuft={stand.phase === 'laeuft'} onClick={retract}>
          Zurücknehmen
        </Taste>
      )}
      {stand?.phase === 'gescheitert' && <Taste onClick={close}>Schließen</Taste>}
    </div>
  );
}
