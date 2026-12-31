/** So lange nach dem Loslassen trifft der Klick noch: Der Browser schickt ihn erst danach. */
const FINGER_NACHLAUF_MS = 500;
/** So lange nach dem letzten Rollen sucht jemand noch seine Zeile. */
const ROLLEN_NACHLAUF_MS = 2000;
/** So lange zielt eine Maus, die sich nicht bewegt: Danach liegt sie nur da. */
const MAUS_RUHE_MS = 10_000;

export interface Zielen {
  subscribe: (melde: () => void) => () => void;
  /** Zielt gerade jemand auf die Liste? */
  isZielend: () => boolean;
  /** Liegt ein Finger auf dem Schirm? */
  hasFinger: () => boolean;
  /** Die Zeile unter Finger oder Zeiger, als `id` ihrer Taste; `null`: keine. */
  getGriff: () => string | null;
  /** Was in der Liste unter Finger oder Zeiger steht: eine Zeile, ein Kopf, eine Taste darunter. */
  getStelle: () => Element | null;
  /** Rollt die Seite, ohne dass es als Rollen von Hand zählt. */
  rolle: (um: number) => void;
  /** Hört am Dokument, solange die Liste steht. */
  start: (liste: () => HTMLElement | null) => () => void;
  /** Prüft den Fokus nach einem neuen Bild: Verschwindet seine Zeile, meldet es der Browser nicht. */
  check: () => void;
}

const stelleVon = (ziel: EventTarget | null): Element | null =>
  ziel instanceof Element ? (ziel.closest('.ll-zeilen-liste > li') ?? ziel) : null;
const griffVon = (stelle: Element | null): string | null =>
  stelle?.querySelector<HTMLElement>(':scope > .ll-zeilen-zeile')?.id || null;

/**
 * Zielt jemand auf die Liste? Der Zeiger steht über ihr, ein Finger liegt auf dem Schirm, die Tastatur
 * steht in ihr, oder es wurde eben noch gerollt.
 *
 * Beim Zeiger zählt erst die Bewegung: Baut sich die Seite unter ihm auf, zielt noch niemand, und nach
 * 10 s Ruhe niemand mehr, bis er sich wieder bewegt. Beim Fokus zählt nur der der Tastatur: Nach Finger
 * und Maus bleibt er auf der Zeile stehen, von der jemand kam, und hielte die Liste an, bis er woanders
 * hintippt.
 */
export function createZielen(): Zielen {
  const zuhoerer = new Set<() => void>();
  let getListe: () => HTMLElement | null = () => null;
  let hasFinger = false;
  let isDarueber = false;
  let hasFokus = false;
  /** An welcher Stelle der Liste zuletzt eine Taste gedrückt wurde: Von da an ist es die Tastatur. */
  let getippt: Element | null = null;
  let stelle: Element | null = null;
  let griff: string | null = null;
  let nachlaufBis = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ruheTimer: ReturnType<typeof setTimeout> | undefined;
  /** Wo die Maus liegt, seit sie ruht; `null`: Sie bewegt sich. */
  let ruht: { x: number; y: number } | null = null;
  /** Dorthin rollte die Seite selbst. */
  let selbst: number | null = null;
  let war = false;

  const isZielend = () => hasFinger || isDarueber || hasFokus || performance.now() < nachlaufBis;
  const melde = () => zuhoerer.forEach((m) => m());
  const update = () => {
    if (isZielend() === war) return;
    war = !war;
    melde();
  };
  const laufeNach = (ms: number) => {
    nachlaufBis = Math.max(nachlaufBis, performance.now() + ms);
    clearTimeout(timer);
    const end = () => {
      const rest = nachlaufBis - performance.now();
      // Der Timer darf einen Hauch zu früh schlagen: Ohne neuen bliebe die Liste stehen.
      if (rest > 0) timer = setTimeout(end, rest);
      else update();
    };
    end();
  };
  const setStelle = (ziel: EventTarget | null) => {
    stelle = stelleVon(ziel);
    const neu = griffVon(stelle);
    if (neu === griff) return;
    griff = neu;
    melde();
  };
  const isInListe = (ziel: EventTarget | null) =>
    ziel instanceof Node && getListe()?.contains(ziel) === true;

  const onFinger = (e: TouchEvent) => {
    const war = hasFinger;
    hasFinger = e.touches.length > 0;
    if (hasFinger && !war) setStelle(isInListe(e.target) ? e.target : null);
    if (!hasFinger) {
      laufeNach(FINGER_NACHLAUF_MS);
      // Der Klick kommt gleich: So lange bleibt die Zeile die unter dem Finger.
      setTimeout(() => !hasFinger && !isDarueber && setStelle(null), FINGER_NACHLAUF_MS);
    }
    update();
  };
  const onZeiger = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    // Verschiebt sich die Seite unter ihr, melden manche Browser eine Bewegung auf der Stelle.
    if (ruht && ruht.x === e.clientX && ruht.y === e.clientY) return;
    ruht = null;
    clearTimeout(ruheTimer);
    const isDa = isInListe(e.target);
    // Taucht die Liste unter einem ruhenden Zeiger auf, meldet der Browser nur das Betreten.
    if (e.type === 'pointermove' || !isDa) isDarueber = isDa;
    if (isDarueber) ruheTimer = setTimeout(rest, MAUS_RUHE_MS, { x: e.clientX, y: e.clientY });
    setStelle(isDarueber ? e.target : null);
    update();
  };
  const rest = (wo: { x: number; y: number }) => {
    ruht = wo;
    onWeg();
  };
  const onWeg = () => {
    isDarueber = false;
    if (!hasFinger) setStelle(null);
    update();
  };
  const check = () => {
    const aktiv = document.activeElement;
    hasFokus = isInListe(aktiv) && (aktiv === getippt || aktiv!.matches(':focus-visible'));
    update();
  };
  const onTaste = () => {
    getippt = document.activeElement;
    check();
  };
  const onRollen = () => {
    const isSelbst = selbst !== null && Math.abs(window.scrollY - selbst) < 1;
    selbst = null;
    if (isSelbst) return;
    laufeNach(ROLLEN_NACHLAUF_MS);
    update();
  };
  const onSichtbar = () => {
    if (!document.hidden) return;
    // Wer das Fenster verlässt, zielt nicht mehr; ein Loslassen meldet dann niemand.
    hasFinger = false;
    onWeg();
  };

  return {
    subscribe: (m) => {
      zuhoerer.add(m);
      return () => zuhoerer.delete(m);
    },
    isZielend: () => war,
    hasFinger: () => hasFinger,
    getGriff: () => griff,
    getStelle: () => stelle,
    rolle: (um) => {
      const vorher = window.scrollY;
      window.scrollBy({ top: um, behavior: 'instant' });
      if (window.scrollY !== vorher) selbst = window.scrollY;
    },
    check,
    start: (liste) => {
      getListe = liste;
      const optionen = { capture: true, passive: true };
      const hoere: [string, (e: never) => void][] = [
        ['touchstart', onFinger],
        ['touchend', onFinger],
        ['touchcancel', onFinger],
        ['pointermove', onZeiger],
        ['pointerover', onZeiger],
        ['keydown', onTaste],
        ['focusin', check],
        // Der Fokus steht erst danach woanders.
        ['focusout', () => queueMicrotask(check)],
        ['scroll', onRollen],
        ['visibilitychange', onSichtbar],
      ];
      for (const [name, tu] of hoere)
        document.addEventListener(name, tu as EventListener, optionen);
      document.documentElement.addEventListener('pointerleave', onWeg);
      return () => {
        for (const [name, tu] of hoere)
          document.removeEventListener(name, tu as EventListener, optionen);
        document.documentElement.removeEventListener('pointerleave', onWeg);
        clearTimeout(timer);
        clearTimeout(ruheTimer);
        ruht = null;
        hasFinger = isDarueber = hasFokus = false;
        nachlaufBis = 0;
        stelle = griff = null;
        war = false;
      };
    },
  };
}
