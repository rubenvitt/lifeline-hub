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
import { AblehnungProvider } from './Ablehnung';
import { WIRD_GESPEICHERT } from './akteEntwurf';
import { useFokusZurueck } from './fokusZurueck';
import { Taste } from './Taste';
import './Quittung.css';

/** So lange steht eine Quittung (Spec, Abschnitt 6). Am Eintrag bleibt der Rückweg länger. */
const QUITTUNG_MS = 10_000;

interface QuittungAngaben {
  /** Was geschah: „Sanitätsgruppe 2 nach Nord verschoben“. */
  text: string;
  /** Nur, wenn der Server den Rückweg annimmt. Lehnt mit dem Fehler der Anfrage ab. */
  zuruecknehmen?: () => Promise<void>;
  /** Woran es geschah: „einheit-6“. Läuft daran ein Schritt, ist der Rückweg gesperrt. */
  sache?: string;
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
  withdraw: (quittung: QuittungAngaben) => void;
  hold: (sache: string) => () => void;
} | null>(null);
const StandContext = createContext<{
  stand: Stand | null;
  isGehalten: boolean;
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

/** Hält die eine Quittung und, davon getrennt, die Ablehnungen. Gezeigt wird sie am {@link QuittungPlatz}. */
export function QuittungProvider({ children }: { children: ReactNode }) {
  const [stand, setStand] = useState<Stand | null>(null);
  /** Woran gerade Schritte laufen, je Schritt einmal. Nicht im `stand`: Dessen Zeit begänne neu. */
  const [laufende, setLaufende] = useState<readonly { sache: string }[]>([]);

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
      withdraw: ({ zuruecknehmen }: QuittungAngaben) =>
        setStand((s) => {
          if (!s || s.zuruecknehmen !== zuruecknehmen) return s;
          // Ein Scheitern bleibt, bis es jemand schließt, nur ohne den Weg, den es nicht mehr gibt.
          return s.phase === 'gescheitert' ? { ...s, zuruecknehmen: undefined } : null;
        }),
      hold: (sache: string) => {
        const schritt = { sache };
        setLaufende((alle) => [...alle, schritt]);
        return () => setLaufende((alle) => alle.filter((s) => s !== schritt));
      },
    }),
    [],
  );

  const retract = async () => {
    if (!stand?.zuruecknehmen || stand.phase === 'laeuft') return;
    const { text, zuruecknehmen, sache } = stand;
    const laufend: Stand = { text, zuruecknehmen, sache, phase: 'laeuft' };
    setStand(laufend);
    try {
      await zuruecknehmen();
      // Eine neuere Quittung bleibt stehen.
      setStand((jetzt) => (jetzt === laufend ? { text, phase: 'zurueckgenommen' } : jetzt));
    } catch (e) {
      setStand({ text, zuruecknehmen, sache, phase: 'gescheitert', grund: fehlerText(e) });
    }
  };

  return (
    <MeldeContext value={meldung}>
      <StandContext
        value={{
          stand,
          isGehalten: laufende.some((s) => s.sache === stand?.sache),
          ort,
          close: () => setStand(null),
          retract: () => void retract(),
        }}
      >
        <AblehnungProvider>{children}</AblehnungProvider>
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
 * Was die Quittung sagt, gilt nicht mehr: Ein anderer hat inzwischen weiter geändert. Ohne neue
 * Meldung; steht schon eine andere da, bleibt sie. Erkannt wird sie an ihrem `zuruecknehmen`.
 */
export function useWithdrawQuittung(): (quittung: QuittungAngaben) => void {
  const kontext = useContext(MeldeContext);
  if (!kontext)
    throw new Error('useWithdrawQuittung muss innerhalb von <QuittungProvider> verwendet werden');
  return kontext.withdraw;
}

/**
 * Sperrt „Zurücknehmen“ einer Quittung zu `sache`, bis das Ergebnis gerufen wird: Solange dort der
 * nächste Schritt läuft, ist offen, was es zurücknähme. Gilt auch, wenn die Seite schon verlassen ist.
 */
export function useHoldQuittung(): (sache: string) => () => void {
  const kontext = useContext(MeldeContext);
  if (!kontext)
    throw new Error('useHoldQuittung muss innerhalb von <QuittungProvider> verwendet werden');
  return kontext.hold;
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
  const { stand, isGehalten, ort, close, retract } = kontext;
  const fokus = useFokusZurueck(stand);
  // Vor der Taste einer offenen Akte blendet `Rahmen.css` sie damit aus.
  useLayoutEffect(() => {
    ort.current?.toggleAttribute('data-auf-seite', isAufSeite(ort.current));
  }, [ort, stand]);

  return (
    <div
      ref={ort}
      className="ll-quittung"
      data-kurz={stand?.isKurz ? '' : undefined}
      data-leer={stand ? undefined : ''}
      {...fokus}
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
        <Taste
          laeuft={stand.phase === 'laeuft' || isGehalten}
          laeuftText={WIRD_GESPEICHERT}
          onClick={retract}
        >
          Zurücknehmen
        </Taste>
      )}
      {stand?.phase === 'gescheitert' && <Taste onClick={close}>Schließen</Taste>}
    </div>
  );
}
