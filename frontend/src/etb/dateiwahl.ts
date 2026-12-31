import { DOKUMENT_ACCEPT } from '../api/dokumente';

/**
 * Die Dateiwahl des Betriebssystems. Solange sie offen ist, kommt die Antwort auf einen vorigen Eintrag
 * vielleicht gerade an; sie darf dem, der wählt, den Entwurf nicht wegziehen ({@link isDateiwahlOffen}).
 */
let isOffen = false;
export const isDateiwahlOffen = (): boolean => isOffen;

/**
 * Nennt die Wahl offen, bis sie endet: mit `change`, mit `cancel`, spätestens mit der nächsten Bedienung
 * der Seite. Ein älterer Browser meldet das Abbrechen nicht, und unter der offenen Wahl kommt auf der
 * Seite nichts an.
 */
function beginDateiwahl(eingabe: HTMLInputElement): void {
  isOffen = true;
  const ende = new AbortController();
  const end = () => {
    isOffen = false;
    ende.abort();
  };
  const { signal } = ende;
  eingabe.addEventListener('change', end, { signal });
  eingabe.addEventListener('cancel', end, { signal });
  document.addEventListener('pointerdown', end, { signal, capture: true });
  document.addEventListener('keydown', end, { signal, capture: true });
}

/** Der Satz, wenn die Dateien ankommen, ihr Entwurf aber schon hinausgeht oder weg ist. */
export const describeNichtAngehaengt = (
  dateien: readonly File[],
  grund = 'Der Eintrag ist nicht mehr offen',
): string => `${dateien.map((d) => d.name).join(', ')} nicht angehängt: ${grund}`;

let letzte: HTMLInputElement | null = null;

/**
 * Öffnet sie mit einem eigenen Eingabefeld außerhalb jeder Fläche. `onWahl` gehört damit zu dem, was beim
 * Druck offen war, und die Dateien kommen auch an, wenn Blatt oder Seite inzwischen weg sind.
 */
export function openDateiwahl(onWahl: (dateien: File[]) => void): void {
  letzte?.remove();
  const eingabe = document.createElement('input');
  letzte = eingabe;
  Object.assign(eingabe, { type: 'file', multiple: true, hidden: true, accept: DOKUMENT_ACCEPT });
  beginDateiwahl(eingabe);
  eingabe.addEventListener('change', () => {
    const dateien = Array.from(eingabe.files ?? []);
    eingabe.remove();
    if (dateien.length > 0) onWahl(dateien);
  });
  eingabe.addEventListener('cancel', () => eingabe.remove());
  document.body.append(eingabe);
  eingabe.click();
}
