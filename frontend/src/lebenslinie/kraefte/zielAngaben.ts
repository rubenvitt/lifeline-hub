import { staerkeText } from '../../anzeige/staerke';
import type { StaerkeSumme } from '../../kraefte/kraeftebild';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { plusStaerke, countEinheiten, type Tafel } from '../../kraefte/tafel/tafelKern';
import { abschnittLagezustand } from '../../theme/statusFarben';
import { standText } from './kraefteText';

/** Was neben dem Namen eines Ziels steht, je Abschnitt und je Einheit; `null` für „ohne Abschnitt“. */
export interface ZielAngaben {
  abschnitte: ReadonlyMap<number | null, string>;
  einheiten: ReadonlyMap<number, string>;
}

const join = (teile: readonly (string | false | null | undefined)[]) =>
  teile.filter(Boolean).join(', ');

/** Worauf es bei der Wahl ankommt: wie stark es dort schon ist und wie die Lage steht. */
export function buildZielAngaben(tafel: Tafel, isStaerkeBekannt: boolean): ZielAngaben {
  const abschnitte = new Map<number | null, string>();
  const einheiten = new Map<number, string>();
  const staerke = (s: StaerkeSumme | null) =>
    isStaerkeBekannt && s && `Stärke\u00a0${staerkeText(s)}`;

  const addEinheiten = (zeilen: readonly RasterZeile[], abschnitt: string) => {
    for (const z of zeilen) {
      if (z.art !== 'einheit' || z.einheitId === null) continue;
      einheiten.set(z.einheitId, join([abschnitt, staerke(z.staerke), standText(z.einheitStatus)]));
      addEinheiten(z.children ?? [], abschnitt);
    }
  };
  const add = (
    id: number | null,
    abschnitt: string,
    karten: readonly RasterZeile[],
    lage?: string,
  ) => {
    const anzahl = karten.reduce((n, k) => n + countEinheiten(k), 0);
    const summe = karten.reduce<StaerkeSumme | null>((s, k) => plusStaerke(s, k.staerke), null);
    abschnitte.set(
      id,
      anzahl === 0
        ? join(['noch keine Einheit', lage])
        : join([staerke(summe), `${anzahl} ${anzahl === 1 ? 'Einheit' : 'Einheiten'}`, lage]),
    );
    addEinheiten(karten, abschnitt);
  };

  add(null, 'ohne Abschnitt', [...tafel.ohne.karten, ...tafel.ohne.nichtUebernommen]);
  for (const g of tafel.spalten.flatMap((s) => s.gruppen))
    add(
      g.abschnittId,
      g.name,
      g.karten,
      g.lagezustand ? abschnittLagezustand[g.lagezustand].label : undefined,
    );
  return { abschnitte, einheiten };
}
