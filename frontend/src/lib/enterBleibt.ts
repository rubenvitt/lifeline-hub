/**
 * Ein Enter wirkt nur dort, wo es gedrückt wurde (LLH-2439).
 *
 * Ein Menü (rc-menu) wählt seinen Eintrag schon beim `keydown`. Öffnet der Eintrag einen Dialog,
 * der den Fokus gleich in sein erstes Feld setzt, kommt das `keypress` DESSELBEN Enter dort an:
 * aus einem Feld sendet es das Formular nativ ab, auf einem Knopf löst es ihn aus. So wies „Patient
 * zuweisen“ im Grundriss sofort den ersten Kandidaten zu, und der Dialog war zu, bevor jemand ihn
 * sah (`e2e/uhs-grundriss-touch.spec.ts`, Lauf unter Last). Wie oft das passiert, hängt nur davon
 * ab, ob der Fokus vor dem `keypress` umzieht: mit Einblendung selten, ohne Bewegung oft.
 *
 * Darum hier, einmal für die ganze App: Hat der Fokus seit dem `keydown` eines Enter gewechselt,
 * bleibt dessen `keypress` ohne Standardwirkung. Das nächste Enter im neuen Feld wirkt wie immer.
 * `useNewGesture` (`pages/einsatzabschnitte/`) schützt einzelne Dialoge schon länger so; dies
 * hier schließt die Lücke für alle.
 */
export function installiereEnterBleibt(dokument: Document = document): () => void {
  let ort: Element | null = null;
  const unten = (e: KeyboardEvent) => {
    if (e.key === 'Enter') ort = dokument.activeElement;
  };
  const zeichen = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && ort !== null && dokument.activeElement !== ort) e.preventDefault();
  };
  const oben = (e: KeyboardEvent) => {
    if (e.key === 'Enter') ort = null;
  };
  dokument.addEventListener('keydown', unten, true);
  dokument.addEventListener('keypress', zeichen, true);
  dokument.addEventListener('keyup', oben, true);
  return () => {
    dokument.removeEventListener('keydown', unten, true);
    dokument.removeEventListener('keypress', zeichen, true);
    dokument.removeEventListener('keyup', oben, true);
  };
}
