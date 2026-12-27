import type { Einheit, EinsatzPersonal } from '../../api/types';
import { baueQualiZeile, qualiEinheiten } from '../../kraefte/arbeitsplatz/arbeitsplatzKern';
import { filterAktive } from '../../kraefte/kraeftebaumKern';
import { einschluesseAus } from '../../kraefte/qualiDeckung';
import { Stand } from '../bausteine';
import { useStammPersonal } from './useStamm';

interface AkteKannProps {
  einheit: Einheit;
  einheiten: readonly Einheit[];
  personal: readonly EinsatzPersonal[];
  /** Was jemand kann, steht im Bestand: Ohne dessen Recht fehlt die Zeile, statt alles zu vermissen. */
  darf: boolean;
}

/** Was die Einheit mit ihren Untereinheiten kann, und welche geforderte Qualifikation ihr fehlt. */
export function AkteKann({ einheit, einheiten, personal, darf }: AkteKannProps) {
  const stamm = useStammPersonal(darf);
  if (!darf || !stamm.personal || !stamm.katalog) return null;
  const kann = new Map(stamm.personal.map((p) => [p.id, p.qualifikationen]));
  const zaehlende = qualiEinheiten(einheit.id, einheiten);
  const zeile = baueQualiZeile(
    filterAktive(personal)
      .filter((p) => p.einheit_id != null && zaehlende.has(p.einheit_id))
      .map((p) => ({ quali: (p.personal_id != null && kann.get(p.personal_id)) || [] })),
    einheit.quali_soll,
    einschluesseAus(stamm.katalog),
  );
  const da = zeile.filter((q) => q.ist > 0);
  const fehlt = zeile.filter((q) => q.fehlt);
  if (zeile.length === 0) return null;
  return (
    <dl className="ll-einheit-angaben">
      {da.length > 0 && (
        <>
          <dt>Kann</dt>
          <dd>{da.map((q) => `${q.label}\u00a0${q.ist}`).join(', ')}</dd>
        </>
      )}
      {fehlt.length > 0 && (
        <>
          <dt>Fehlt</dt>
          <dd>
            <Stand art="beachten">
              {fehlt.map((q) => `${q.label}\u00a0${(q.soll ?? 0) - q.ist}`).join(', ')}
            </Stand>
          </dd>
        </>
      )}
    </dl>
  );
}
