import {
  createContext,
  createElement,
  useContext,
  useEffectEvent,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

interface Stand {
  /** Wo der Rahmen in der neuen Seite steht; `null` auf einer alten Seite. */
  ort: HTMLElement | null;
  /** Der Platz ersetzt gerade den Inhalt, statt daneben zu stehen. */
  isStatt: boolean;
  isBelegt: boolean;
}

/**
 * Der eine Platz neben dem Inhalt, von zwei Seiten benutzt: Eine neue Seite stellt ihn bereit
 * (`bausteine/Seite.tsx`), der Rahmen belegt ihn (`RahmenPlatz.tsx`). Er liegt neben React wie
 * `SeiteContext`, damit nur die beiden neu zeichnen.
 */
class PlatzSpeicher {
  private stand: Stand = { ort: null, isStatt: false, isBelegt: false };
  private raeumer: (() => void) | null = null;
  private readonly hoerer = new Set<() => void>();

  readonly subscribe = (h: () => void) => {
    this.hoerer.add(h);
    return () => void this.hoerer.delete(h);
  };
  readonly getStand = () => this.stand;

  private set(neu: Partial<Stand>) {
    this.stand = { ...this.stand, ...neu };
    for (const h of this.hoerer) h();
  }
  readonly setOrt = (ort: HTMLElement | null) => this.set({ ort });
  readonly setStatt = (isStatt: boolean) => {
    if (isStatt !== this.stand.isStatt) this.set({ isStatt });
  };
  belege(raeumer: () => void) {
    this.raeumer = raeumer;
    this.set({ isBelegt: true });
    return () => {
      this.raeumer = null;
      this.set({ isBelegt: false });
    };
  }
  /** Bittet den Rahmen, den Platz freizugeben. */
  readonly raeume = () => this.raeumer?.();

  /** Die neue Seite, die Akten öffnen kann; ohne sie geht der Rahmen den gewöhnlichen Weg. */
  private opener: ((pfad: string) => boolean) | null = null;
  readonly setOpener = (opener: ((pfad: string) => boolean) | null) => {
    this.opener = opener;
  };
  readonly openAkte = (pfad: string): boolean => this.opener?.(pfad) ?? false;
}

const PlatzContext = createContext<PlatzSpeicher | null>(null);

export function PlatzProvider({ children }: { children?: ReactNode }) {
  const [speicher] = useState(() => new PlatzSpeicher());
  return createElement(PlatzContext.Provider, { value: speicher }, children);
}

function useSpeicher(): PlatzSpeicher {
  const speicher = useContext(PlatzContext);
  if (!speicher) throw new Error('Der Seitenplatz braucht den neuen Einsatzrahmen (PlatzProvider)');
  return speicher;
}

/** Für die Seite: ihr Platz und ob ihn der Rahmen gerade belegt. */
export function useSeitenPlatz() {
  const speicher = useSpeicher();
  const isBelegt = useSyncExternalStore(speicher.subscribe, () => speicher.getStand().isBelegt);
  return {
    isBelegt,
    ort: speicher.setOrt,
    setStatt: speicher.setStatt,
    setOpener: speicher.setOpener,
    raeume: speicher.raeume,
  };
}

/**
 * Für den Rahmen: öffnet `pfad` im Platz der Seite und meldet `true`, wenn es eine ihrer Akten ist.
 * Nur so weicht der Rahmen, und die Liste daneben behält Filter und Rollstand.
 */
export const useOpenAkte = (): ((pfad: string) => boolean) => useSpeicher().openAkte;

/** Für die Ortszeile: Steht gerade etwas statt des Inhalts? */
export function useIsPlatzStatt(): boolean {
  const speicher = useSpeicher();
  return useSyncExternalStore(speicher.subscribe, () => speicher.getStand().isStatt);
}

/**
 * Für den Rahmen: belegt den Platz, solange die Komponente steht. `isBelegt` ist erst nach dem
 * ersten Zeichnen wahr, zusammen mit der Seite, die dafür Platz macht; vorher ginge der Fokus in
 * eine noch verborgene Fläche.
 */
export function useBelegung(onSchliessen: () => void): Stand {
  const speicher = useSpeicher();
  const raeume = useEffectEvent(onSchliessen);
  useLayoutEffect(() => speicher.belege(() => raeume()), [speicher]);
  return useSyncExternalStore(speicher.subscribe, speicher.getStand);
}
