import { inHuelle } from '../huelle/faehigkeiten';

/**
 * Auf anderem Schirm öffnen (LLH-2732, Teil 6 des Epics LLH-2726), nur im Browser.
 *
 * Chrome und Edge kennen die Window Management API (`getScreenDetails`). Hängt am Rechner ein
 * zweiter Schirm und hat die Person sie freigegeben, öffnen „Im anderen Fenster öffnen“ und „Wand
 * öffnen“ ihr Fenster dort, so groß wie der Schirm; die Wand bittet zusätzlich um Vollbild.
 *
 * Alles andere bleibt wie heute, ohne Hinweis in der Oberfläche (die Erklärung steht in der
 * Hilfe): Safari und Firefox kennen die Schnittstelle nicht, mit einem Schirm (`isExtended`) fragt
 * die Seite nichts, eine verweigerte Freigabe öffnet ein normales Fenster. In der Desktop-App
 * legt die Hülle ihre Fenster selbst (LLH-2731), dort greift dieser Weg nie.
 *
 * Die Freigabe fragt der Browser beim ersten Öffnen mit zwei Schirmen selbst ab. Ein Fenster darf
 * die Seite nur kurz nach dem Klick öffnen (Chrome: 5 s); antwortet die Person nicht in
 * `ANTWORT_FRIST_MS`, öffnet das Fenster wie heute, und die Antwort gilt beim nächsten Mal.
 */

/** Wie lange das Öffnen auf die Schirmangaben (und eine offene Freigabe-Frage) wartet. */
export const ANTWORT_FRIST_MS = 3000;

/** Was die Seite von einem Schirm braucht (Teil von `ScreenDetailed`). */
export interface Schirm {
  left: number;
  top: number;
  width: number;
  height: number;
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  isPrimary?: boolean;
}

/** Was die Seite von `getScreenDetails()` braucht. */
export interface SchirmAngaben {
  screens: readonly Schirm[];
  currentScreen: Schirm;
}

/** Wozu das Fenster dient: ein Nebenfenster zum Arbeiten oder die Wand für den Fernseher. */
export type Zweck = 'neben' | 'wand';

interface MitSchirmen {
  getScreenDetails?: () => Promise<SchirmAngaben>;
}

const flaeche = (s: Schirm) => s.width * s.height;

const gleicherSchirm = (a: Schirm, b: Schirm) =>
  a === b || (a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height);

/** Abstand der Mitten zweier Schirme (zum Ordnen, ohne Wurzel). */
function abstand(a: Schirm, b: Schirm): number {
  const dx = a.left + a.width / 2 - (b.left + b.width / 2);
  const dy = a.top + a.height / 2 - (b.top + b.height / 2);
  return dx * dx + dy * dy;
}

/**
 * Der Schirm für das neue Fenster, nie der, auf dem dieses Fenster steht; ohne anderen `null`.
 *
 * - **Wand:** der größte andere Schirm, das ist im ELW der Fernseher.
 * - **Nebenfenster:** der nächste andere Schirm. Stehen zwei oder mehr zur Wahl, nie der größte,
 *   damit das Nebenfenster nicht auf dem Fernseher landet.
 *
 * Gleich große gelten in der Reihenfolge, die der Browser nennt.
 */
export function waehleSchirm(angaben: SchirmAngaben, zweck: Zweck): Schirm | null {
  const andere = angaben.screens.filter((s) => !gleicherSchirm(s, angaben.currentScreen));
  if (andere.length === 0) return null;
  const groesster = andere.reduce((g, s) => (flaeche(s) > flaeche(g) ? s : g));
  if (zweck === 'wand') return groesster;
  const kandidaten = andere.length > 1 ? andere.filter((s) => s !== groesster) : andere;
  return kandidaten.reduce((n, s) =>
    abstand(s, angaben.currentScreen) < abstand(n, angaben.currentScreen) ? s : n,
  );
}

/** Lage und Größe für `window.open`: die nutzbare Fläche des Schirms (ohne Taskleiste, Dock). */
export function merkmaleAuf(schirm: Schirm, zweck: Zweck): string {
  const lage = [
    `left=${Math.round(schirm.availLeft)}`,
    `top=${Math.round(schirm.availTop)}`,
    `width=${Math.round(schirm.availWidth)}`,
    `height=${Math.round(schirm.availHeight)}`,
  ];
  // `fullscreen` öffnet in Chrome mit Freigabe gleich im Vollbild; wer es nicht kennt, übergeht es.
  return ['popup', ...(zweck === 'wand' ? ['fullscreen'] : []), ...lage].join(',');
}

/**
 * Kann es überhaupt einen anderen Schirm geben? Ohne Schnittstelle, in einer Hülle oder mit einem
 * Schirm `false`; dann öffnet der Aufrufer sofort wie heute, ohne zu warten.
 */
export function andererSchirmMoeglich(): boolean {
  if (typeof window === 'undefined' || inHuelle()) return false;
  if (typeof (window as MitSchirmen).getScreenDetails !== 'function') return false;
  return (window.screen as Screen & { isExtended?: boolean }).isExtended === true;
}

const warte = (ms: number) => new Promise<null>((fertig) => setTimeout(() => fertig(null), ms));

/** Stand der Freigabe; wer `window-management` nicht kennt, sagt `null`. */
async function freigabe(): Promise<PermissionState | null> {
  try {
    const stand = await navigator.permissions.query({
      name: 'window-management' as PermissionName,
    });
    return stand.state;
  } catch {
    return null;
  }
}

/**
 * Die Schirmangaben, wenn ein anderer Schirm möglich und freigegeben ist, sonst `null`. Fragt die
 * Freigabe ab, wenn sie noch offen ist, wartet darauf aber höchstens `frist` Millisekunden.
 */
export async function schirmAngaben(frist = ANTWORT_FRIST_MS): Promise<SchirmAngaben | null> {
  if (!andererSchirmMoeglich()) return null;
  if ((await freigabe()) === 'denied') return null;
  const holen = (window as MitSchirmen).getScreenDetails;
  if (!holen) return null;
  const angaben = holen.call(window).catch(() => null);
  return Promise.race([angaben, warte(frist)]);
}

/**
 * Öffnet `pfad` auf einem anderen Schirm, wenn es einen gibt und die Freigabe da ist, sonst genau
 * wie vor LLH-2732 mit den Merkmalen `wieHeute`. `zusatz` hängt nur am Weg auf den anderen Schirm
 * (etwa `noopener`, das in `wieHeute` schon steht). Gibt das Fenster zurück (mit `noopener` `null`).
 */
export function oeffneAufAnderemSchirm(
  pfad: string,
  ziel: string,
  zweck: Zweck,
  wieHeute: string | undefined,
  zusatz: readonly string[] = [],
): Promise<Window | null> {
  const ohneSchirm = () => window.open(pfad, ziel, wieHeute);
  if (!andererSchirmMoeglich()) return Promise.resolve(ohneSchirm());
  return schirmAngaben().then(
    (angaben) => {
      const schirm = angaben ? waehleSchirm(angaben, zweck) : null;
      if (!schirm) return ohneSchirm();
      return window.open(pfad, ziel, [merkmaleAuf(schirm, zweck), ...zusatz].join(','));
    },
    () => ohneSchirm(),
  );
}
