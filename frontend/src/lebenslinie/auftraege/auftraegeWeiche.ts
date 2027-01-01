import { matchPath } from 'react-router';
import { liesErlaubt } from '../../routing/useAdressWert';
import type { GruppenKey } from './gruppen';

/** Die Vollseite eines Befehls und die Druckansicht eines Auftrags sind noch die alten. */
export const isAlteAuftraegeAnsicht = (pathname: string): boolean =>
  ['/einsaetze/:id/auftraege/befehle/:befehlId', '/einsaetze/:id/auftraege/:auftragId/druck'].some(
    (muster) => matchPath(muster, pathname) !== null,
  );

const ALTE_SICHT = { offen: true, abgeschlossen: true, verlauf: true } as const;
const ALTE_BEFEHLE_SICHT = { entwurf: true, freigegeben: true } as const;

/**
 * Schreibt eine Adresse der alten Seite in die Angaben der neuen um, an Ort und Stelle: aus dem Reiter
 * der Befehle wird die Eingrenzung `art=befehle`, aus der Sicht die Frage. „Verlauf“ hat keine Entsprechung
 * mehr, seine Zeiten stehen in der Akte. Links aus Tagebuch, Hinweisen und Push gelten so weiter.
 */
export function toNeueAngaben(p: URLSearchParams): void {
  const isBefehle = !p.has('auftrag') && p.get('reiter') === 'befehle';
  const setFrage = (frage: GruppenKey) => {
    if (!p.has('frage')) p.set('frage', frage);
  };
  if (isBefehle) {
    // Der Link auf einen Befehl meint ihn, nicht den Reiter: Seine Akte geht auf, die Liste bleibt ganz.
    if (!p.has('befehl')) p.set('art', 'befehle');
    // Beide Reiter standen in einer Adresse; die Filter der Aufträge galten bei den Befehlen nicht.
    for (const name of ['q', 'empf', 'nur', 'richtung', 'sicht']) p.delete(name);
    for (const name of ['q', 'empf']) {
      const wert = p.get(`befehle_${name}`);
      if (wert) p.set(name, wert);
    }
    if (liesErlaubt(p, 'befehle_sicht', ALTE_BEFEHLE_SICHT) === 'entwurf') setFrage('entwurf');
  } else if (liesErlaubt(p, 'sicht', ALTE_SICHT) === 'abgeschlossen') setFrage('abgeschlossen');
  for (const name of ['reiter', 'sicht', 'befehle_q', 'befehle_empf', 'befehle_sicht'])
    p.delete(name);
}
