/**
 * Rollt ein Blatt in sich, bis das Element samt dem Namen seines Feldes zu sehen ist; ist es höher als
 * das Blatt, steht sein Anfang oben. Die Seite bleibt stehen.
 */
export function showInBlatt(element: HTMLElement) {
  const inhalt = element.closest('.ll-akte-inhalt');
  if (!inhalt) return;
  const { top, bottom } = (element.closest('.ll-schreibfeld') ?? element).getBoundingClientRect();
  const sicht = inhalt.getBoundingClientRect();
  if (top < sicht.top) inhalt.scrollTop -= sicht.top - top;
  else if (bottom > sicht.bottom)
    inhalt.scrollTop += Math.min(bottom - sicht.bottom, top - sicht.top);
}
