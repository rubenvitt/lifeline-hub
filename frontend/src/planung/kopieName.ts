import { PLANUNG_BEZEICHNUNG_MAX } from '../api/eingabegrenzen';

/**
 * Vorschlag für die Bezeichnung einer Kopie (LLH-2299): „<Name> (Kopie)“, ist der schon vergeben
 * „(Kopie 2)“, „(Kopie 3)“ … Vergeben heißt wie beim Server ohne Unterschied der Groß- und
 * Kleinschreibung. Zu lange Namen werden vorne gekürzt, damit der Zusatz bleibt.
 */
export function kopieName(name: string, vergeben: readonly string[]): string {
  const belegt = new Set(vergeben.map((n) => n.trim().toLocaleLowerCase('de')));
  const basis = name.trim();
  for (let nr = 1; nr < 1000; nr += 1) {
    const zusatz = nr === 1 ? ' (Kopie)' : ` (Kopie ${nr})`;
    const vorschlag = `${basis.slice(0, PLANUNG_BEZEICHNUNG_MAX - zusatz.length).trimEnd()}${zusatz}`;
    if (!belegt.has(vorschlag.toLocaleLowerCase('de'))) return vorschlag;
  }
  return basis;
}
