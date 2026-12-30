import { useSyncExternalStore } from 'react';
import { theme } from 'antd';
import type { Breakpoint } from 'antd';

/**
 * Viewport-Primitiv (LFH-329 · B1/H24) — **der einzige erlaubte Zugang** zu Breiten- und
 * Zeigerfragen im Produktivcode, erzwungen von `useViewport.guard.test.ts`.
 *
 * ── Die Schwellen kommen aus antd und werden NICHT gespiegelt ───────────────────────────
 * `md` = 768, `lg` = 992 (antd `theme/util/alias.js`). Eine zweite Wahrheit in
 * `theme/tokens.ts` driftete still. `screenMD` am `ConfigProvider` zu überschreiben ist
 * verboten: antds `validateBreakpoints` WIRFT bei widersprüchlichen Nachbarn.
 *
 * ── `xs` ist ausgeschlossen ─────────────────────────────────────────────────────────────
 * `xs` ist als einzige Stufe eine `max-width`-Abfrage; `abBreite('xs')` läse sich als Umkehrung
 * dessen, was der Name verspricht. {@link AbBreitePunkt} schließt die Stufe am Typ aus. Dieselbe
 * Warnung gilt für die roh mitgelieferte {@link ViewportZustand.screens}-Karte.
 *
 ── Ein Satz Hörer für die ganze Seite (LFH-947) ───────────────────────────────────────
 * Die Abfragen leben in EINEM modulweiten Store (`useSyncExternalStore`): sieben Breiten aus
 * antds Schwellen (`theme.getDesignToken()`, dieselbe Karte wie `Grid.useBreakpoint`) und die
 * Zeigerfrage, `istRechner`, dazu acht Höhenfragen ({@link HOEHEN}), also höchstens 17 Hörer, egal
 * wie viele Zeilen fragen. Vorher hing jede
 * Zeitachsenzeile 8 eigene an (`Grid.useBreakpoint` baut seinen Beobachter je Instanz). Der
 * Store hängt sich beim ersten Abonnenten an und beim letzten ab; der Snapshot ist ein
 * stabiles Objekt, das nur bei einer geänderten Antwort neu entsteht.
 *
 * ── „Unbekannt" ist BREIT, nicht schmal ────────────────────────────────────────────────
 * Der Store antwortet schon beim ersten Render. Fehlt eine Stufe in der Karte (rohe Karte von
 * außen, `abBreiteAus`), gilt sie als breit: der Primärkontext Fükw bekommt den unkorrigierten
 * Render, statt dass für einen Frame das Handy-Layout aufblitzt.
 *
 * ── Zeigersignal: `(pointer: coarse)`, nicht `(any-pointer: coarse)` ────────────────────
 * `pointer` beschreibt den PRIMÄREN Zeiger; `any-pointer` schlüge auch am Fükw-Laptop mit
 * Touchscreen an. Das Signal belegt über {@link zeigerIstGrob} die Dichtestufe vor, wenn keine
 * Wahl gespeichert ist (LFH-361). Preis: ein 2-in-1-Tablet mit Tastatur meldet `fine` und
 * startet kompakt — lieber eine Stufe zu eng als ein Umschalter, der sich beim Neuladen
 * zurückdreht.
 *
 * ── Neben, nicht statt der Container-Abfragen ───────────────────────────────────────────
 * Die Staffelung in `theme/sprache.css` (1100/700 px) misst die Fläche des INHALTS, dieser Hook
 * den Viewport. Zwei Fragen, zwei Zahlen.
 */

/** Zeigerabfrage für Berührungsbedienung. Bewusst der primäre Zeiger — siehe Dateikopf. */
const ZEIGER_GROB = '(pointer: coarse)';

/** Breakpoints, ab denen sinnvoll „mindestens so breit" gefragt werden kann — ohne `xs`. */
export type AbBreitePunkt = Exclude<Breakpoint, 'xs'>;

/** Die Screens-Karte in antds Form (`Grid.useBreakpoint`). */
type ScreensKarte = Partial<Record<Breakpoint, boolean>>;

interface ViewportZustand {
  /**
   * Karte in antds Form. Achtung: `screens.xs` ist eine
   * `max-width`-Aussage und damit nicht wie die übrigen Stufen zu lesen.
   */
  screens: ScreensKarte;
  /** Ist der Viewport mindestens so breit wie dieser Breakpoint? Unbekannt ⇒ ja. */
  abBreite: (punkt: AbBreitePunkt) => boolean;
  /** Schmaler als `md` (768) — der Handy-/Einhand-Fall. */
  istSchmal: boolean;
  /** Ab {@link RECHNER_AB}: Der Kopf der Lebenslinie trägt seine Bereiche selbst. */
  istRechner: boolean;
  /** Primärer Zeiger ist grob (Finger/Handschuh) statt Maus/Stift. */
  istBeruehrung: boolean;
  /**
   * Ist das Fenster für die volle ETB-Erfassung dieser Dichte zu niedrig (Change
   * `kwc2yszv-etb-neuentwurf`, design.md D9)? Gemessen an der Regel „Leiste höchstens halbe
   * Fensterhöhe“: die volle Leiste ist kompakt rund 160, komfortabel 250, im Handschuh-Betrieb 356 px
   * hoch. Die Dichte kommt als `controlHeight` (30/48/72).
   */
  istNiedrigBei: (controlHeight: number) => boolean;
  /** Ist das Fenster niedriger als diese Höhe? */
  istNiedrigerAls: (hoehe: (typeof HOEHEN)[number]) => boolean;
}

/**
 * Am Handy, auch quer: Im neuen Einsatzrahmen weicht hier die Ortszeile, das Übungsband ist flacher,
 * und die Haupttaste der Seite steht unten (`HauptPlatz.tsx`).
 */
export const isAmHandy = ({
  istSchmal,
  istNiedrigerAls,
}: Pick<ViewportZustand, 'istSchmal' | 'istNiedrigerAls'>): boolean =>
  istSchmal || istNiedrigerAls(500);

/** Ab hier passen die fünf Bereiche in den Kopf (`docs/design/…/ansichten/15-rahmen.md`, 1). */
export const RECHNER_AB = 1366;

/** Fensterhöhen, unter denen die volle ETB-Erfassung je Dichte über die halbe Höhe ragte. */
export const NIEDRIG_UNTER = { kompakt: 320, komfortabel: 500, handschuh: 740 } as const;
/**
 * Alle Höhen, nach denen jemand fragt: die der ETB-Erfassung und die von Zeitlinie und Schreibzeile
 * (`lebenslinie/rahmen/schreibzeileKern.ts`).
 */
const HOEHEN = [320, 500, 540, 640, 720, 740, 760, 1000] as const;
const NIEDRIG_ABFRAGEN = HOEHEN.map((h) => `(max-height: ${h - 1}px)`);

/** Die Schwelle zur Steuerhöhe einer Dichte. */
export function niedrigSchwelle(
  controlHeight: number,
): (typeof NIEDRIG_UNTER)[keyof typeof NIEDRIG_UNTER] {
  if (controlHeight >= 72) return NIEDRIG_UNTER.handschuh;
  if (controlHeight >= 48) return NIEDRIG_UNTER.komfortabel;
  return NIEDRIG_UNTER.kompakt;
}

/**
 * Reine Ableitung, damit die Erst-Render-Semantik prüfbar ist, ohne zu rendern.
 * `!== false` statt `=== true`: `undefined` (noch unbekannt) zählt als breit.
 */
export function abBreiteAus(screens: ScreensKarte, punkt: AbBreitePunkt): boolean {
  return screens[punkt] !== false;
}

/**
 * Einmalige Momentaufnahme der Zeigerart, ohne Hook und ohne Zuhörer — für Aufrufer, die VOR
 * dem ersten Render fragen: die Vorbelegung der Dichtestufe in `theme/ThemeModeProvider.tsx`
 * (LFH-361 · B5a).
 *
 * Sie steht HIER, weil der Viewport-Guard Medienabfragen im Primitiv verlangt und
 * `ThemeModeProvider.tsx` nur für die Dunkelmodus-Frage freigestellt ist.
 *
 * Wer auf ÄNDERUNGEN reagieren muss, nimmt {@link useViewport}, nicht dies.
 */
export function zeigerIstGrob(): boolean {
  return window.matchMedia(ZEIGER_GROB).matches;
}

/** Die Breitenabfragen in antds Form (`responsiveObserver`), aus den Schwellen des Themes. */
function breitenAbfragen(): Record<Breakpoint, string> {
  const t = theme.getDesignToken();
  return {
    xs: `(max-width: ${t.screenXSMax}px)`,
    sm: `(min-width: ${t.screenSM}px)`,
    md: `(min-width: ${t.screenMD}px)`,
    lg: `(min-width: ${t.screenLG}px)`,
    xl: `(min-width: ${t.screenXL}px)`,
    xxl: `(min-width: ${t.screenXXL}px)`,
    xxxl: `(min-width: ${t.screenXXXL}px)`,
  };
}

interface Momentaufnahme {
  screens: ScreensKarte;
  istRechner: boolean;
  istBeruehrung: boolean;
  /** Je Schwelle aus {@link HOEHEN}: liegt das Fenster darunter? */
  niedrig: boolean[];
}

/**
 * Die Abfragen, gebaut beim ersten Fragen und gehalten, solange jemand abonniert. Eine
 * `MediaQueryList` antwortet über `matches` immer aktuell; Hörer hängen nur an Abonnenten.
 */
let abfragen: {
  breiten: [Breakpoint, MediaQueryList][];
  rechner: MediaQueryList;
  zeiger: MediaQueryList;
  niedrig: MediaQueryList[];
} | null = null;
const abonnenten = new Set<() => void>();
let letzte: Momentaufnahme | null = null;

function gebaut() {
  abfragen ??= {
    breiten: Object.entries(breitenAbfragen()).map(([punkt, abfrage]) => [
      punkt as Breakpoint,
      window.matchMedia(abfrage),
    ]),
    rechner: window.matchMedia(`(min-width: ${RECHNER_AB}px)`),
    zeiger: window.matchMedia(ZEIGER_GROB),
    niedrig: NIEDRIG_ABFRAGEN.map((abfrage) => window.matchMedia(abfrage)),
  };
  return abfragen;
}

function benachrichtige() {
  for (const melde of [...abonnenten]) melde();
}

function abonniere(melde: () => void): () => void {
  const { breiten, rechner, zeiger, niedrig } = gebaut();
  if (abonnenten.size === 0) {
    for (const [, mql] of breiten) mql.addEventListener('change', benachrichtige);
    rechner.addEventListener('change', benachrichtige);
    zeiger.addEventListener('change', benachrichtige);
    for (const mql of niedrig) mql.addEventListener('change', benachrichtige);
  }
  abonnenten.add(melde);
  return () => {
    abonnenten.delete(melde);
    if (abonnenten.size === 0) {
      for (const [, mql] of breiten) mql.removeEventListener('change', benachrichtige);
      rechner.removeEventListener('change', benachrichtige);
      zeiger.removeEventListener('change', benachrichtige);
      for (const mql of niedrig) mql.removeEventListener('change', benachrichtige);
      // Ohne Abonnenten frisch bauen: die nächste Seite fragt die dann gültige Umgebung.
      abfragen = null;
    }
  };
}

/**
 * Liest die Antworten (`matches`) und gibt die letzte Momentaufnahme zurück, solange sie gleich
 * sind — `useSyncExternalStore` verlangt einen stabilen Snapshot.
 */
function momentaufnahme(): Momentaufnahme {
  const { breiten, rechner, zeiger, niedrig } = gebaut();
  const istBeruehrung = zeiger.matches;
  const unter = niedrig.map((mql) => mql.matches);
  const vorher = letzte;
  if (
    vorher &&
    vorher.istRechner === rechner.matches &&
    vorher.istBeruehrung === istBeruehrung &&
    vorher.niedrig.every((w, i) => w === unter[i]) &&
    breiten.every(([punkt, mql]) => vorher.screens[punkt] === mql.matches)
  ) {
    return vorher;
  }
  const screens: ScreensKarte = {};
  for (const [punkt, mql] of breiten) screens[punkt] = mql.matches;
  letzte = { screens, istRechner: rechner.matches, istBeruehrung, niedrig: unter };
  return letzte;
}

/**
 * Ohne Fenster (Server-Rendering, etwa die Vorschauen des Design Systems) gilt die breite Ansicht
 * mit feinem Zeiger: jede Breite erreicht, keine Höhe unterschritten. Die App selbst rendert nur im
 * Browser und fragt diese Aufnahme nie.
 */
const SERVER_AUFNAHME: Momentaufnahme = {
  screens: { xs: false, sm: true, md: true, lg: true, xl: true, xxl: true },
  istRechner: true,
  istBeruehrung: false,
  niedrig: NIEDRIG_ABFRAGEN.map(() => false),
};

/** Gemeinsame Ableitung je Momentaufnahme, damit auch `abBreite` eine stabile Referenz bleibt. */
const zustaende = new WeakMap<Momentaufnahme, ViewportZustand>();

export function useViewport(): ViewportZustand {
  const aufnahme = useSyncExternalStore(abonniere, momentaufnahme, () => SERVER_AUFNAHME);
  let zustand = zustaende.get(aufnahme);
  if (!zustand) {
    const { screens, istRechner, istBeruehrung, niedrig } = aufnahme;
    const abBreite = (punkt: AbBreitePunkt) => abBreiteAus(screens, punkt);
    const istNiedrigerAls = (hoehe: (typeof HOEHEN)[number]) =>
      niedrig[HOEHEN.indexOf(hoehe)] === true;
    const istNiedrigBei = (controlHeight: number) =>
      istNiedrigerAls(niedrigSchwelle(controlHeight));
    zustand = {
      screens,
      abBreite,
      istSchmal: !abBreite('md'),
      istRechner,
      istBeruehrung,
      istNiedrigBei,
      istNiedrigerAls,
    };
    zustaende.set(aufnahme, zustand);
  }
  return zustand;
}
