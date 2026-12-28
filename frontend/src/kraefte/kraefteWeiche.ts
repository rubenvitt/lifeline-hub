import type { Path } from 'react-router';

type Ort = Pick<Path, 'pathname' | 'search'>;

/**
 * Steht an dieser Adresse auch im neuen Rahmen noch die alte Ansicht? Bei den Kräften sind das
 * „Personen“, „Verlauf“ und „Einheit aus Vorlage“. Alte Links in die Seite einer Einheit
 * (`?feld=telefon`) öffnen den Teil ihrer Akte (`lebenslinie/kraefte/useAkteSprung.ts`).
 */
export function isAlteKraefteAnsicht({ pathname, search }: Ort): boolean {
  if (pathname.endsWith('/kraefteuebersicht')) {
    const ansicht = new URLSearchParams(search).get('ansicht');
    return ansicht === 'personen' || ansicht === 'verlauf';
  }
  const einheit = /\/einheiten\/([^/]+)(\/.*)?$/.exec(pathname);
  return einheit !== null && (!/^\d+$/.test(einheit[1]) || einheit[2] !== undefined);
}

/**
 * Die Adresse einer Einheit als Akte an der Tafel (`/einheiten/6?mittel=ef-3` →
 * `/kraefteuebersicht?einheit=6&mittel=ef-3`), damit ein Alarm daneben sie öffnen kann wie die Tafel
 * selbst. Alles andere bleibt, wie es ist.
 */
export function toTafelAdresse(pfad: string): string {
  return pfad.replace(
    /^(.*)\/einheiten\/(\d+)(?:\?(.*))?$/,
    (_, vorn: string, id: string, suche?: string) =>
      `${vorn}/kraefteuebersicht?einheit=${id}${suche ? `&${suche}` : ''}`,
  );
}
