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
import { useBestaetigungsRiegel } from '../../components/ungewoehnlichRiegel';
import { useOhneVerbindung } from '../../offline/verbindung';
import { AblehnungProvider } from './Ablehnung';
import { WIRD_GESPEICHERT } from './akteEntwurf';
import { useFokusZurueck } from './fokusZurueck';
import { ruecknahmeFehler } from './ohneAntwort';
import { Taste } from './Taste';
import './Quittung.css';

/** So lange steht eine Quittung (Spec, Abschnitt 6). Am Eintrag bleibt der Rückweg länger. */
const QUITTUNG_MS = 10_000;

interface QuittungAngaben {
  /** Was geschah: „Sanitätsgruppe 2 nach Nord verschoben“. */
  text: string;
  /** Nur, wenn der Server den Rückweg annimmt. Lehnt mit dem Fehler der Anfrage ab. */
  zuruecknehmen?: () => Promise<void>;
  /** Woran es geschah: „einheit-6“. Läuft an einer davon ein Schritt, ist der Rückweg gesperrt. */
  sache?: string | readonly string[];
  /** Der nächste Schritt daran, solange sie steht: „Berichtigen“. Nicht neben `zuruecknehmen`. */
  handlung?: { text: string; onClick: () => void };
  /** Der Text steht noch woanders ganz: Hier genügt eine Reihe, auch am Handy. */
  isKurz?: boolean;
  /** Ergänzt die Quittung mit diesem Text. Steht sie nicht mehr da, geschieht nichts. */
  statt?: string;
}

interface Stand extends QuittungAngaben {
  phase: 'steht' | 'laeuft' | 'gescheitert' | 'zurueckgenommen';
  /** Der ganze Satz, warum das Zurücknehmen nicht als gelungen dasteht. */
  grund?: string;
}

/** Bleibt gleich, solange der Rahmen steht: Wer nur meldet oder beendet, wird nicht neu gezeichnet. */
const MeldeContext = createContext<{
  melde: (quittung: QuittungAngaben) => void;
  end: () => void;
  withdraw: (quittung: QuittungAngaben) => void;
  hold: (...sachen: string[]) => () => void;
} | null>(null);
/** Ob an einer Sache gerade ein Schritt läuft; eine neue Funktion, sobald sich daran etwas ändert. */
const BelegtContext = createContext<((sache: string) => boolean) | null>(null);
const StandContext = createContext<{
  stand: Stand | null;
  isGehalten: boolean;
  ort: RefObject<HTMLDivElement | null>;
  close: () => void;
  tap: () => void;
  retract: () => void;
  /** Der nächste Schritt an der Quittung: Sie geht, er beginnt. */
  proceed: () => void;
} | null>(null);

/**
 * Liegt sie auf der Seite statt auf dem, was am unteren Rand klebt? Gemessen, weil es an Höhe, Hand,
 * offenem Blatt und Länge des Texts hängt.
 */
const isAufSeite = (ort: HTMLElement | null): boolean => {
  const rand = ort?.closest('.ll-rahmen-unten');
  return !!ort && !!rand && ort.getBoundingClientRect().top < rand.getBoundingClientRect().top - 1;
};

/** Liest immer, was jetzt läuft: Ein zweiter Druck kann noch vor dem nächsten Bild kommen. */
const buildIsBelegt = (laufende: RefObject<readonly (readonly string[])[]>) => (sache: string) =>
  laufende.current.some((sachen) => sachen.includes(sache));

/** Ein laufendes Zurücknehmen und sein Scheitern bleiben stehen. */
const isVergaenglich = (s: Stand | null) => s?.phase === 'steht' || s?.phase === 'zurueckgenommen';

/** Hält die eine Quittung und, davon getrennt, die Ablehnungen. Gezeigt wird sie am {@link QuittungPlatz}. */
export function QuittungProvider({ children }: { children: ReactNode }) {
  const [stand, setStand] = useState<Stand | null>(null);
  /** Woran gerade Schritte laufen, je Schritt einmal. Nicht im `stand`: Dessen Zeit begänne neu. */
  const laufende = useRef<readonly (readonly string[])[]>([]);
  const [isBelegt, setIsBelegt] = useState(() => buildIsBelegt(laufende));

  useEffect(() => {
    // Ein laufendes Zurücknehmen und sein Scheitern verschwinden nicht von selbst (Regel 17).
    if (!isVergaenglich(stand)) return;
    const timer = setTimeout(() => setStand(null), QUITTUNG_MS);
    return () => clearTimeout(timer);
  }, [stand]);

  const ort = useRef<HTMLDivElement>(null);
  /** Schließt die Taste ihr Blatt, liegt die Quittung an deren Stelle: Der zweite Tipp träfe sie. */
  const riegel = useBestaetigungsRiegel();
  const meldung = useMemo(
    () => ({
      melde: ({ statt, ...quittung }: QuittungAngaben) => {
        // Eine Ergänzung ist kein neuer Schritt.
        if (statt === undefined) riegel.angefragt();
        setStand((s) =>
          statt === undefined || (s?.phase === 'steht' && s.text === statt)
            ? { ...quittung, phase: 'steht' }
            : s,
        );
      },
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
      hold: (...sachen: string[]) => {
        const change = (neu: typeof laufende.current) => {
          laufende.current = neu;
          setIsBelegt(() => buildIsBelegt(laufende));
        };
        change([...laufende.current, sachen]);
        return () => change(laufende.current.filter((s) => s !== sachen));
      },
    }),
    [riegel],
  );

  const retract = async () => {
    if (!stand?.zuruecknehmen || stand.phase === 'laeuft' || riegel.gesperrt()) return;
    const { text, zuruecknehmen, sache } = stand;
    const laufend: Stand = { text, zuruecknehmen, sache, phase: 'laeuft' };
    setStand(laufend);
    try {
      await zuruecknehmen();
      // Eine neuere Quittung bleibt stehen.
      setStand((jetzt) => (jetzt === laufend ? { text, phase: 'zurueckgenommen' } : jetzt));
    } catch (e) {
      setStand({ text, zuruecknehmen, sache, phase: 'gescheitert', grund: ruecknahmeFehler(e) });
    }
  };

  return (
    <MeldeContext value={meldung}>
      <StandContext
        value={{
          stand,
          isGehalten: [stand?.sache ?? []].flat().some(isBelegt),
          ort,
          close: () => setStand(null),
          tap: () => {
            if (!riegel.gesperrt()) setStand((s) => (isVergaenglich(s) ? null : s));
          },
          retract: () => void retract(),
          proceed: () => {
            if (riegel.gesperrt()) return;
            setStand(null);
            stand?.handlung?.onClick();
          },
        }}
      >
        <BelegtContext value={isBelegt}>
          <AblehnungProvider>{children}</AblehnungProvider>
        </BelegtContext>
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
 * Belegt `sachen`, bis das Ergebnis gerufen wird: „Zurücknehmen“ einer Quittung dazu ist so lange
 * gesperrt, und wer dort schreibt, fragt {@link useIsBelegt}. Schritte an derselben Sache laufen so
 * nacheinander, auch wenn jemand die Seite dazwischen verlässt.
 */
export function useHoldQuittung(): (...sachen: string[]) => () => void {
  const kontext = useContext(MeldeContext);
  if (!kontext)
    throw new Error('useHoldQuittung muss innerhalb von <QuittungProvider> verwendet werden');
  return kontext.hold;
}

/** Ob an einer Sache gerade ein Schritt läuft ({@link useHoldQuittung}). */
export function useIsBelegt(): (sache: string) => boolean {
  const isBelegt = useContext(BelegtContext);
  if (!isBelegt)
    throw new Error('useIsBelegt muss innerhalb von <QuittungProvider> verwendet werden');
  return isBelegt;
}

/**
 * Für die Zeile, über der die Quittung liegt: Wer dort weiterschreibt, schiebt sie weg. `null` ohne
 * Quittung und solange ein Zurücknehmen läuft oder gescheitert ist, denn das bleibt stehen.
 */
export function useDismissQuittung(): (() => void) | null {
  const kontext = useContext(StandContext);
  if (!kontext)
    throw new Error('useDismissQuittung muss innerhalb von <QuittungProvider> verwendet werden');
  return isVergaenglich(kontext.stand) ? kontext.close : null;
}

/** Für den Druck auf die Quittung selbst: Er gibt frei, was unter ihr liegt, der Rest eines Doppeltipps nicht. */
export function useTapQuittung(): () => void {
  const kontext = useContext(StandContext);
  if (!kontext)
    throw new Error('useTapQuittung muss innerhalb von <QuittungProvider> verwendet werden');
  return kontext.tap;
}

/**
 * Die eine Stelle, an der die Quittung steht; ohne Quittung nimmt sie keinen Platz. `ohneHandlung`:
 * Ihr nächster Schritt führt hier nirgends hin, die Taste dazu fehlt.
 */
export function QuittungPlatz({ ohneHandlung = false }: { ohneHandlung?: boolean }) {
  const kontext = useContext(StandContext);
  if (!kontext) throw new Error('QuittungPlatz muss innerhalb von <QuittungProvider> stehen');
  const { stand, isGehalten, ort, close, retract, proceed } = kontext;
  const fokus = useFokusZurueck(stand);
  const isOhneNetz = useOhneVerbindung();
  const laeuft = stand?.phase === 'laeuft' || isGehalten;
  // Vor der Taste einer offenen Akte blendet `Rahmen.css` sie damit aus. Der Sperrgrund macht sie höher.
  useLayoutEffect(() => {
    ort.current?.toggleAttribute('data-auf-seite', isAufSeite(ort.current));
  }, [ort, stand, isOhneNetz]);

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
          {stand.grund}
        </span>
      )}
      {stand?.zuruecknehmen && (
        <Taste
          laeuft={laeuft}
          laeuftText={WIRD_GESPEICHERT}
          gesperrt={isOhneNetz && !laeuft ? 'ohne Netz' : undefined}
          onClick={retract}
        >
          Zurücknehmen
        </Taste>
      )}
      {stand?.handlung && !ohneHandlung && <Taste onClick={proceed}>{stand.handlung.text}</Taste>}
      {stand?.phase === 'gescheitert' && <Taste onClick={close}>Schließen</Taste>}
    </div>
  );
}
