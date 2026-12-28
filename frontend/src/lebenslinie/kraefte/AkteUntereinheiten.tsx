import EinheitZeichen from '../../kraefte/EinheitZeichen';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { AkteTeil } from './AkteTeil';
import type { BlockLage } from './EinheitBlock';
import { untereinheiten } from './kraefteText';

/** Was der Einheit untersteht; ein Druck öffnet ihre Akte, wie auf der Tafel. */
export function AkteUntereinheiten({
  zeile,
  lage,
}: {
  zeile: RasterZeile;
  lage: Pick<BlockLage, 'isStaerkeBekannt' | 'onOpen'>;
}) {
  const unter = untereinheiten(zeile);
  if (unter.length === 0) return null;
  return (
    <AkteTeil titel="Untereinheiten">
      <ul className="ll-akte-liste">
        {unter.map((z) => (
          <li key={z.key} className="ll-einheit-kopf">
            <button
              type="button"
              className="ll-einheit-name"
              onClick={() => lage.onOpen(z.einheitId!)}
            >
              <EinheitZeichen tz={z.tz} ohneRahmen />
              <span>{z.bezeichnung}</span>
            </button>
            <span className="ll-einheit-staerke">
              <span className="ll-nur-vorlesen">Stärke </span>
              {lage.isStaerkeBekannt ? (z.staerke?.gesamt ?? 0) : '—'}
            </span>
          </li>
        ))}
      </ul>
    </AkteTeil>
  );
}
