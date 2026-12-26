import type { Path } from 'react-router';

type Ort = Pick<Path, 'pathname' | 'search'>;

/** Aufträge und Reiter, die nur die alte Seite der Einheit kennt. */
const ALTE_ANGABEN = ['reiter', 'feld', 'mittel'];

const einheitAus = (pathname: string) => /\/einheiten\/([^/]+)(\/.*)?$/.exec(pathname);

/**
 * Steht an dieser Adresse auch im neuen Rahmen noch die alte Ansicht? Bei den Kräften sind das
 * „Personen“ und „Verlauf“, die alte Seite der Einheit (`?ansicht=seite`) und „Einheit aus Vorlage“.
 */
export function isAlteKraefteAnsicht({ pathname, search }: Ort): boolean {
  const params = new URLSearchParams(search);
  const ansicht = params.get('ansicht');
  if (pathname.endsWith('/kraefteuebersicht'))
    return ansicht === 'personen' || ansicht === 'verlauf';
  const einheit = einheitAus(pathname);
  if (!einheit) return false;
  return (
    !/^\d+$/.test(einheit[1]) ||
    einheit[2] !== undefined ||
    ansicht === 'seite' ||
    isAlterLink(params)
  );
}

const isAlterLink = (params: URLSearchParams) => ALTE_ANGABEN.some((name) => params.has(name));

/**
 * Ein alter Link in die Seite der Einheit (`?feld=telefon`) mit `ansicht=seite` dazu, sonst `null`.
 * Die Seite räumt ihre Aufträge aus der Adresse; ohne die Marke stünde danach die Tafel da.
 */
export function buildSeitenAdresse({ pathname, search }: Ort): Ort | null {
  const params = new URLSearchParams(search);
  if (!einheitAus(pathname) || params.has('ansicht') || !isAlterLink(params)) return null;
  params.set('ansicht', 'seite');
  return { pathname, search: `?${params}` };
}

/**
 * Die Adresse einer Einheit als Akte an der Tafel (`/einheiten/6` → `/kraefteuebersicht?einheit=6`),
 * damit ein Alarm daneben sie öffnen kann wie die Tafel selbst. Alles andere bleibt, wie es ist.
 */
export function toTafelAdresse(pfad: string): string {
  return pfad.replace(/^(.*)\/einheiten\/(\d+)$/, '$1/kraefteuebersicht?einheit=$2');
}
