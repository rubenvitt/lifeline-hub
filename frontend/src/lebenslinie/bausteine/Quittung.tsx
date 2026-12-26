import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type ReactNode,
  type RefObject,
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
  /** Der Text steht noch woanders ganz: Hier genügt eine Reihe, auch am Handy. */
  isKurz?: boolean;
}

interface Stand extends QuittungAngaben {
  phase: 'steht' | 'laeuft' | 'gescheitert' | 'zurueckgenommen';
  /** Warum das Zurücknehmen scheiterte. */
  grund?: string;
}

/** Bleibt gleich, solange der Rahmen steht: Wer nur meldet oder beendet, wird nicht neu gezeichnet. */
const MeldeContext = createContext<{
  melde: (quittung: QuittungAngaben) => void;
  end: () => void;
} | null>(null);
const StandContext = createContext<{
  stand: Stand | null;
  ort: RefObject<HTMLDivElement | null>;
  close: () => void;
  retract: () => void;
} | null>(null);

/**
 * Liegt sie auf der Seite statt auf dem, was am unteren Rand klebt? Gemessen, weil es an Höhe, Hand,
 * offenem Blatt und Länge des Texts hängt.
 */
const isAufSeite = (ort: HTMLElement | null): boolean => {
  const rand = ort?.closest('.ll-rahmen-unten');
  return !!ort && !!rand && ort.getBoundingClientRect().top < rand.getBoundingClientRect().top - 1;
};

/** Hält die eine Quittung. Gezeigt wird sie am {@link QuittungPlatz} darin. */
export function QuittungProvider({ children }: { children: ReactNode }) {
  const [stand, setStand] = useState<Stand | null>(null);

  useEffect(() => {
    // Ein laufendes Zurücknehmen und sein Scheitern verschwinden nicht von selbst (Regel 17).
    if (stand?.phase !== 'steht' && stand?.phase !== 'zurueckgenommen') return;
    const timer = setTimeout(() => setStand(null), QUITTUNG_MS);
    return () => clearTimeout(timer);
  }, [stand]);

  const ort = useRef<HTMLDivElement>(null);
  const meldung = useMemo(
    () => ({
      melde: (quittung: QuittungAngaben) => setStand({ ...quittung, phase: 'steht' }),
      end: () => {
        const isVerdeckend = isAufSeite(ort.current);
        setStand((s) => {
          if (s?.phase !== 'steht' && s?.phase !== 'zurueckgenommen') return s;
          return s.zuruecknehmen && !isVerdeckend ? s : null;
        });
      },
    }),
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
    <MeldeContext value={meldung}>
      <StandContext
        value={{ stand, ort, close: () => setStand(null), retract: () => void retract() }}
      >
        {children}
      </StandContext>
    </MeldeContext>
  );
}

/** Meldet, was geschah. Eine zweite Quittung ersetzt die erste. */
export function useQuittung(): (quittung: QuittungAngaben) => void {
  const kontext = useContext(MeldeContext);
  if (!kontext)
    throw new Error('useQuittung muss innerhalb von <QuittungProvider> verwendet werden');
  return kontext.melde;
}

const nichts = () => undefined;

/**
 * Für das Öffnen der nächsten Akte: Die Quittung gehört zum vorigen Schritt und läge sonst auf deren
 * Tasten. Mit „Zurücknehmen“ geht sie nur, wo sie wirklich auf der Seite liegt; der Rückweg bleibt am
 * Eintrag. Ohne Rahmen tut es nichts.
 */
export function useEndQuittung(): () => void {
  return useContext(MeldeContext)?.end ?? nichts;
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
  const { stand, ort, close, retract } = kontext;
  /** Woher der Fokus kam; dorthin geht er zurück, wenn die Taste unter ihm verschwindet. */
  const herkunft = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (document.activeElement !== document.body) return;
    herkunft.current?.focus({ preventScroll: true });
    herkunft.current = null;
  }, [stand]);

  return (
    <div
      ref={ort}
      className="ll-quittung"
      data-kurz={stand?.isKurz ? '' : undefined}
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
