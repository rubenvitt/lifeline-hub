import type { Rollenart } from '../../api/types';

/** „UHS · 2 Einheiten · Leitstelle“: die Besetzung eines Drehbuchs in einer Zeile (LLH-2716). */
export function besetzungText(cast: readonly { kind: Rollenart }[]): string {
  const zahl = (art: Rollenart) => cast.filter((r) => r.kind === art).length;
  const teile: string[] = [];
  const uhs = zahl('uhs');
  const einheiten = zahl('einheit');
  const leitstellen = zahl('leitstelle');
  if (uhs > 0) teile.push(uhs === 1 ? 'UHS' : `${uhs} UHS`);
  if (einheiten > 0) teile.push(einheiten === 1 ? 'Einheit' : `${einheiten} Einheiten`);
  if (leitstellen > 0) teile.push(leitstellen === 1 ? 'Leitstelle' : `${leitstellen} Leitstellen`);
  return teile.length > 0 ? teile.join(' · ') : '–';
}
