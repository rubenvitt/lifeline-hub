import { matchPath } from 'react-router';
import { isBisherigeListe } from '../routing/deeplinks';

/** Ansichten der Liste, die es nur auf der alten Seite gibt. */
const ALTE_ANSICHTEN: readonly (string | null)[] = ['karte', 'anmeldung'];

/**
 * Steht an dieser Adresse auch im neuen Rahmen noch die alte Ansicht? Umgebaut ist nur die Liste:
 * Aufnahme, Akte und Drucke liegen unter ihr, Karte und Anmeldung sind Ansichten von ihr.
 */
export function isAlteBetroffeneAnsicht(pfad: string, suche: string): boolean {
  if (matchPath('/einsaetze/:id/personen/*', pfad)?.params['*']) return true;
  if (!matchPath('/einsaetze/:id/personen', pfad)) return false;
  const params = new URLSearchParams(suche);
  return ALTE_ANSICHTEN.includes(params.get('ansicht')) || isBisherigeListe(params);
}
