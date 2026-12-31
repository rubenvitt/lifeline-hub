import {
  createContext,
  createElement,
  useContext,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { PlatzProvider } from './PlatzContext';

/** Die Seitenformen der Spec, Abschnitt 5.2. */
export type Seitenform =
  | 'handlung'
  | 'bestand'
  | 'akte'
  | 'tafel'
  | 'strom'
  | 'plan'
  | 'karte'
  | 'dokument'
  | 'erfassung'
  | 'schritte'
  | 'zaehlflaeche'
  | 'anzeige'
  | 'einrichtung'
  | 'zugang';

/** Eine Taste, die die Seite in die Ortszeile gibt. */
export interface SeitenTaste {
  text: string;
  onClick: () => void;
  gesperrt?: string;
  laeuft?: boolean;
  /**
   * Tritt zurück, solange im Platz ein Formular offen ist: Dessen Taste ist dann die eine gefüllte
   * (Regel 8).
   */
  ruhig?: boolean;
  /** Am Handy steht sie unten beim Daumen statt in der Ortszeile, solange sie nicht gesperrt ist. */
  isUnten?: boolean;
}

export interface SeitenAngaben {
  titel: string;
  /** Die eine Haupttaste der Seite. */
  haupt?: SeitenTaste;
  /** Seltenes unter „Mehr“. */
  mehr?: readonly { text: string; onWahl: () => void; gesperrt?: string }[];
  form: Seitenform;
}

interface Stand {
  seite: SeitenAngaben | null;
  /** Ohne Anmeldung alt. Beim Wechsel gilt der letzte Stand, bis die nächste Seite dasteht. */
  isAlt: boolean;
}

/**
 * Hält die angemeldete Seite neben React: Meldet eine Seite bei jedem Rendern ihre Tasten neu, so
 * zeichnen sich nur Ortszeile und Kopf neu, nicht der Rahmen samt der Seite selbst.
 */
class SeitenSpeicher {
  private stand: Stand;
  private anmelder: symbol | null = null;
  private readonly hoerer = new Set<() => void>();

  constructor(isNeu: boolean) {
    this.stand = { seite: null, isAlt: !isNeu };
  }

  readonly subscribe = (h: () => void) => {
    this.hoerer.add(h);
    return () => void this.hoerer.delete(h);
  };
  readonly getStand = () => this.stand;

  private set(stand: Stand) {
    this.stand = stand;
    for (const h of this.hoerer) h();
  }
  announce(wer: symbol, seite: SeitenAngaben) {
    this.anmelder = wer;
    this.set({ seite, isAlt: false });
  }
  leave(wer: symbol) {
    if (this.anmelder !== wer) return;
    this.anmelder = null;
    this.set({ ...this.stand, seite: null });
  }
  /** Die Seite steht. Hat sich keine angemeldet, ist es eine alte. */
  arrive() {
    if (!this.stand.seite && !this.stand.isAlt) this.set({ seite: null, isAlt: true });
  }
}

const SeiteContext = createContext<SeitenSpeicher | null>(null);

interface SeiteProviderProps {
  /** Beim ersten Bild: Die Route führt zu einer neuen Seite, die noch lädt (`NEUE_MODULE`). */
  isNeu?: boolean;
  children: ReactNode;
}

export function SeiteProvider({ isNeu = false, children }: SeiteProviderProps) {
  const [speicher] = useState(() => new SeitenSpeicher(isNeu));
  return createElement(
    SeiteContext.Provider,
    { value: speicher },
    createElement(PlatzProvider, null, children),
  );
}

function useSpeicher(): SeitenSpeicher {
  const speicher = useContext(SeiteContext);
  if (!speicher) throw new Error('useSeite braucht den neuen Einsatzrahmen (SeiteProvider)');
  return speicher;
}

/**
 * Meldet eine neue Seite am Rahmen an. Ohne diesen Ruf gilt sie als alt: Der Rahmen zeigt dann
 * weder Titel noch Tasten, und das Licht bleibt höchstens Dämmerung. Auch der Ladezustand einer
 * neuen Seite meldet sich an (Rückfall eines `Suspense`), sonst wechselte das Licht beim Laden.
 */
export function useSeite(seite: SeitenAngaben): void {
  const speicher = useSpeicher();
  const [wer] = useState(() => Symbol('seite'));
  // Im Layout-Effekt, damit Titel und Licht mit dem ersten Bild der Seite stehen.
  useLayoutEffect(() => speicher.announce(wer, seite));
  useLayoutEffect(() => () => speicher.leave(wer), [speicher, wer]);
}

export function useAngemeldeteSeite(): SeitenAngaben | null {
  const speicher = useSpeicher();
  return useSyncExternalStore(speicher.subscribe, () => speicher.getStand().seite);
}

export function useIsAlteSeite(): boolean {
  const speicher = useSpeicher();
  return useSyncExternalStore(speicher.subscribe, () => speicher.getStand().isAlt);
}

/** Steht im Baum direkt nach der Seite: Seine Effekte laufen nach ihren. */
export function SeitenAnkunft(): null {
  const speicher = useSpeicher();
  useLayoutEffect(() => speicher.arrive());
  return null;
}
