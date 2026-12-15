import type { ElementLueckeArt } from './fernmeldeskizze';

/**
 * Die Folge der Lücken in einem Plan des Fernmeldewesens (LLH-2603): ‹ › im gemeinsamen Kopf
 * (`fernmeldewesen/PlanKopf.tsx`) springt von Lücke zu Lücke, in Lesefolge des Plans, am Ende
 * wieder von vorn.
 *
 * Jede gezählte Lücke (`luecken.ts:countLuecken`) steht in genau EINEM Element mit
 * `data-luecke="<element>:<art>"`; der Elementschlüssel ist der der Skizze (`fs`, `ab-<id>`,
 * `eh-<id>`, `ks-<id>`, `sg-<id>`), die Art eine der {@link LUECKEN_ARTEN}. Das Element ist
 * fokussierbar, auch ohne Schreibrecht. Steht eine Stelle mehrfach im Plan, trägt nur das erste
 * Vorkommen die Marke; {@link lueckenImDom} entdoppelt zur Sicherheit (erstes gewinnt).
 * Schlüssel und Regeln für alle drei Pläne: `/mnt/project-files/LLH-2603/luecken-schluessel.md`.
 */

/** Eine Art je Zeile von `countLuecken`. */
export type LueckenArt = ElementLueckeArt;

export const LUECKEN_ARTEN: readonly LueckenArt[] = [
  'ohne-sprechgruppe',
  'keine-gemeinsame',
  'ohne-funkrufname',
  'ohne-telefon',
  'lokal-ohne-zuordnung',
  'ein-teilnehmer',
  'leitstelle',
];

/** Das Attribut, an dem ein Plan seine Lücken auszeichnet. */
export const LUECKE_ATTRIBUT = 'data-luecke';

export function lueckenSchluessel(element: string, art: LueckenArt): string {
  return `${element}:${art}`;
}

export function teileLueckenSchluessel(
  schluessel: string,
): { element: string; art: LueckenArt } | null {
  const i = schluessel.lastIndexOf(':');
  if (i <= 0) return null;
  const art = schluessel.slice(i + 1) as LueckenArt;
  return LUECKEN_ARTEN.includes(art) ? { element: schluessel.slice(0, i), art } : null;
}

/**
 * Wohin ‹ › springt: von `aktuell` (Index in der Folge, `null` = noch keine Lücke gewählt) einen
 * Schritt in `richtung`, umlaufend. Ohne Lücken `null`. Vorwärts ohne Stand beginnt vorn,
 * rückwärts hinten.
 */
export function naechsteLuecke(
  anzahl: number,
  aktuell: number | null,
  richtung: 1 | -1,
): number | null {
  if (anzahl <= 0) return null;
  if (aktuell == null || aktuell < 0 || aktuell >= anzahl) return richtung === 1 ? 0 : anzahl - 1;
  return (aktuell + richtung + anzahl) % anzahl;
}

/** Alle Lücken unter `wurzel` in DOM-Folge, je Schlüssel das erste Vorkommen. */
export function lueckenImDom(wurzel: ParentNode): (HTMLElement | SVGElement)[] {
  const gesehen = new Set<string>();
  const liste: (HTMLElement | SVGElement)[] = [];
  for (const el of wurzel.querySelectorAll<HTMLElement | SVGElement>(`[${LUECKE_ATTRIBUT}]`)) {
    const s = el.getAttribute(LUECKE_ATTRIBUT);
    if (!s || gesehen.has(s)) continue;
    gesehen.add(s);
    liste.push(el);
  }
  return liste;
}

/** Die Ansage nach einem Sprung, z. B. „Lücke 3 von 7: EA 4, kein Telefon“. */
export function lueckenAnsage(position: number, anzahl: number, name: string): string {
  const kopf = `Lücke ${position + 1} von ${anzahl}`;
  return name.trim() ? `${kopf}: ${name.trim()}` : kopf;
}
