import { createContext, useContext } from 'react';
import { HERVORGEHOBEN } from '../../components/Datensicht';

/**
 * Markiertes Mittel im Arbeitsplatz der Einheit (LLH-2559): „Ansehen“ an einem Ausfall- oder
 * Material-Hinweis der Tafel öffnet den Arbeitsplatz mit `?mittel=<Schlüssel>` (Auftrag,
 * `routing/deeplinks.ts`, `einheitDetailPfad`). Die Seite wählt den Reiter, in dem die Zeile steht,
 * hebt sie und den Hinweis hervor und rollt sie in den Blick.
 *
 * Schlüssel wie im Raster der Kräfte (`kraefte/meldebildRaster.ts`): `ef-<id>` Fahrzeug,
 * `ep-<id>` Person, `em-<id>` Material.
 */
export type MittelSchluessel = `${'ef' | 'ep' | 'em'}-${number}`;

const MUSTER = /^(ef|ep|em)-(\d+)$/;

/** Umkehr von `?mittel=`: ein unbekannter Wert wird ganz verworfen. */
export function parseMittelMarke(params: URLSearchParams): MittelSchluessel | undefined {
  const wert = params.get('mittel');
  const m = wert ? MUSTER.exec(wert) : null;
  return m && Number(m[2]) > 0 ? (wert as MittelSchluessel) : undefined;
}

/**
 * Der Reiter, in dem die Zeile des Mittels steht: eigenes Material der Einheit im Reiter
 * „Material“, Fahrzeuge und Personen in „Besatzung“. Material auf einem Fahrzeug hat keine eigene
 * Zeile im Arbeitsplatz; dann bleibt der Reiter, wie er ist (`null`), und nur der Hinweis trägt
 * die Markierung.
 */
export function reiterDesMittels(
  schluessel: MittelSchluessel,
  eigenesMaterial: readonly number[],
): 'besatzung' | 'material' | null {
  const [art, id] = schluessel.split('-');
  if (art === 'em') return eigenesMaterial.includes(Number(id)) ? 'material' : null;
  return 'besatzung';
}

const MittelMarkeContext = createContext<string | null>(null);

export const MittelMarkeAnbieter = MittelMarkeContext.Provider;

/** Das markierte Mittel; außerhalb des Arbeitsplatzes ist nie etwas markiert. */
export function useMittelMarke(): string | null {
  return useContext(MittelMarkeContext);
}

/**
 * Eigenschaften der Zeile eines Mittels: `data-mittel` als Ziel des Rollens und die Klasse der
 * Hervorhebung, solange das Mittel markiert ist.
 */
export function mittelZeile(
  schluessel: string,
  markiert: string | null,
): { 'data-mittel': string; className: string | undefined } {
  return {
    'data-mittel': schluessel,
    className: markiert === schluessel ? HERVORGEHOBEN : undefined,
  };
}
