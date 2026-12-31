/** Wo zuletzt ein Zeiger drückte; `null`, sobald jemand mit der Tastatur weitermacht. */
let druck: { x: number; y: number } | null = null;
document.addEventListener('pointerdown', (e) => (druck = { x: e.clientX, y: e.clientY }), true);
document.addEventListener('keydown', () => (druck = null), true);

/** Luft zwischen Finger und Bestätigung, wenn eigens dafür gerollt wird. */
const LUFT = 8;

function getRollflaeche(e: Element): Element {
  for (let p = e.parentElement; p && p !== document.body; p = p.parentElement)
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY))
      return p;
  return document.scrollingElement ?? document.documentElement;
}

/** Trifft ein Druck an derselben Stelle jetzt `ziel`? */
function liegtUnterDemFinger(ziel: Element): boolean {
  if (!druck) return false;
  const { left, right, top, bottom } = ziel.getBoundingClientRect();
  return druck.x >= left && druck.x <= right && druck.y >= top && druck.y <= bottom;
}

const isImBild = (ziel: Element): boolean => {
  const { left, right, top, bottom } = ziel.getBoundingClientRect();
  return [top + 2, bottom - 2].every((y) =>
    ziel.contains(document.elementFromPoint((left + right) / 2, y)),
  );
};

/**
 * Rollt eine gestellte `Rueckfrage` ins Bild, nur so weit wie nötig und ohne Animation: erst den
 * Weg zurück, dann die Frage, zuletzt die Bestätigung, damit wenigstens sie dasteht, wenn nicht alles
 * passt. Läge sie danach dort, wo der Finger gerade drückte, rückt sie über ihn hinaus, und wo das
 * nicht geht, darunter.
 */
export function rolleRueckfrageInsBild(frage: Element, zurueck: Element, ja: Element): void {
  for (const e of [zurueck, frage, ja]) e.scrollIntoView?.({ block: 'nearest' });
  if (!druck || !liegtUnterDemFinger(ja)) return;
  const flaeche = getRollflaeche(ja);
  const vorher = flaeche.scrollTop;
  flaeche.scrollTop += ja.getBoundingClientRect().bottom - druck.y + LUFT;
  if (!liegtUnterDemFinger(ja) && isImBild(ja)) return;
  flaeche.scrollTop = vorher;
  flaeche.scrollTop -= druck.y + LUFT - ja.getBoundingClientRect().top;
}

/** Steht dieser Klick dort, wo zuletzt gedrückt wurde? Der zweite eines Doppeltipps tut es. */
export const isGleicheStelle = (
  a: { clientX: number; clientY: number },
  b: { x: number; y: number } | null,
): boolean => b !== null && Math.hypot(a.clientX - b.x, a.clientY - b.y) < 24;
export const getDruck = () => druck;
