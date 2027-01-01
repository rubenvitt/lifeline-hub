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
  /** Wo quer am Handy der Hinweis der Seite neben ihrem Titel steht; sonst `null`. */
  hinweisOrt: HTMLElement | null;
  hasHinweis: boolean;
  /** Wo quer am Handy Suche und „Filter“ der Seite neben ihrem Titel stehen; sonst `null`. */
  suchOrt: HTMLElement | null;
}

/**
 * Der eine Platz neben dem Inhalt, von zwei Seiten benutzt: Eine neue Seite stellt ihn bereit
 * (`bausteine/Seite.tsx`), der Rahmen belegt ihn (`RahmenPlatz.tsx`). Er liegt neben React wie
 * `SeiteContext`, damit nur die beiden neu zeichnen.
 */
class PlatzSpeicher {
  private stand: Stand = {
    ort: null,
    isStatt: false,
    isBelegt: false,
    hinweisOrt: null,
    hasHinweis: false,
    suchOrt: null,
  };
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
  readonly setHinweisOrt = (hinweisOrt: HTMLElement | null) => this.set({ hinweisOrt });
  readonly setSuchOrt = (suchOrt: HTMLElement | null) => this.set({ suchOrt });
  /** Mehrere zugleich: „3 neue zeigen“ und die Suche der Seite. */
  private gehalten = 0;
  /** Solange einer steht, weicht die Ortszeile nicht. */
  readonly holdHinweis = () => {
    this.gehalten += 1;
    this.set({ hasHinweis: true });
    return () => {
      this.gehalten -= 1;
      this.set({ hasHinweis: this.gehalten > 0 });
    };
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

/** Für die Ortszeile: der Ort des Hinweises und ob gerade einer darin steht. */
export function useHinweisPlatz() {
  const speicher = useSpeicher();
  return {
    setHinweisOrt: speicher.setHinweisOrt,
    hasHinweis: useSyncExternalStore(speicher.subscribe, () => speicher.getStand().hasHinweis),
  };
}

/**
 * Für die Seite: wohin ihr Hinweis quer am Handy gehört, wo er am unteren Rand den Inhalt zudeckte.
 * `null`: Er steht, wo er sonst steht. Mit `isDa` bleibt die Ortszeile so lange stehen.
 */
export function useHinweisOrt(isDa: boolean): HTMLElement | null {
  const speicher = useSpeicher();
  const ort = useSyncExternalStore(speicher.subscribe, () => speicher.getStand().hinweisOrt);
  const isDort = isDa && ort !== null;
  useLayoutEffect(() => (isDort ? speicher.holdHinweis() : undefined), [speicher, isDort]);
  return ort;
}

/** Für die Ortszeile: der Ort für Suche und „Filter“. */
export const useSuchPlatz = () => useSpeicher().setSuchOrt;

const OHNE_RAHMEN = new PlatzSpeicher();

/**
 * Für die `Fragenleiste`: wohin Suche und „Filter“ quer am Handy gehören. Dort nähmen sie der Liste die
 * halbe Höhe. `null`: Sie stehen über der Liste, wie auch ohne Rahmen.
 */
export function useSuchOrt() {
  const { subscribe, getStand } = useContext(PlatzContext) ?? OHNE_RAHMEN;
  return { subscribe, ort: useSyncExternalStore(subscribe, () => getStand().suchOrt) };
}

/**
 * Für den Rahmen: belegt den Platz, solange die Komponente steht. `isBelegt` ist erst nach dem
 * ersten Zeichnen wahr, zusammen mit der Seite, die dafür Platz macht; vorher ginge der Fokus in
 * eine noch verborgene Fläche.
 */
export function useBelegung(onSchliessen: () => void) {
  const speicher = useSpeicher();
  const raeume = useEffectEvent(onSchliessen);
  useLayoutEffect(() => speicher.belege(() => raeume()), [speicher]);
  const stand = useSyncExternalStore(speicher.subscribe, speicher.getStand);
  return { ...stand, subscribe: speicher.subscribe };
}
