/** Was jemand drücken kann; ein Glied einer Reihe trägt `tabindex="-1"` und ist trotzdem eines. */
const BEDIENBAR = 'a, button, input, select, textarea, summary, [tabindex]:not([tabindex="-1"])';

let letztes: Element | null = null;
function merke(e: Event) {
  letztes = e.target instanceof Element ? e.target.closest(BEDIENBAR) : null;
}
document.addEventListener('click', merke, true);
document.addEventListener('keydown', merke, true);

/**
 * Arbeitet hier gerade jemand mit der Tastatur? Der Browser zeigt den Rahmen um eine von selbst
 * fokussierte Akte auch nach einem Finger; am Handy liegt er dann um den ganzen Schirm (`Akte.css`).
 */
const markTastatur = (isTastatur: boolean) =>
  document.documentElement.toggleAttribute('data-mit-tasten', isTastatur);
document.addEventListener('pointerdown', () => markTastatur(false), true);
document.addEventListener('keydown', () => markTastatur(true), true);

/**
 * Woran zuletzt jemand gedrückt hat, sonst, was den Fokus hat. Das Ereignis geht vor: Safari gibt
 * einer Taste beim Tippen keinen Fokus, er steht dann auf der Seite oder einer Fläche ringsum.
 */
export const letzterAusloeser = (): Element | null =>
  letztes?.isConnected ? letztes : document.activeElement;
