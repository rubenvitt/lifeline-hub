import type { ReactNode } from 'react';
import type { EinheitPerioden, SchichtplanGrenzwerte } from '../../api/types';
import type { AbrufZustand } from '../../api/abrufZustand';
import type { RasterZeile } from '../../kraefte/meldebildRaster';
import { Stand } from '../bausteine';
import { Auftrag, Faellig, type BlockLage } from './EinheitBlock';
import { zitatText } from './folge';
import { dienstText, hinweisTexte, rueckmeldungText } from './kraefteText';

interface AkteLageProps {
  zeile: RasterZeile;
  lage: Omit<BlockLage, 'gefunden'>;
  dienst: {
    zustand: AbrufZustand;
    perioden: EinheitPerioden['perioden'] | undefined;
    grenzwerte: SchichtplanGrenzwerte | undefined;
    jetztMs: number;
  };
  /** Darf die Person lesen, wer dazugehört? Dann nennt der Hinweis, wer ausfiel. */
  isPersonalFrei: boolean;
  /** Was sich gegen die Hinweise gleich tun lässt. */
  abhilfe?: ReactNode;
}

/** Was die Einheit meldet, was sie tut, was ihr fehlt und wie lange sie schon da ist. */
export function AkteLage({ zeile, lage, dienst, isPersonalFrei, abhilfe }: AkteLageProps) {
  const rueckmeldung = lage.rueckmeldung.get(zeile.key);
  const alle = lage.hinweise.get(zeile.key) ?? [];
  // Die Dienstzeit hat ihre eigene Zeile, wie die Rückmeldung.
  const zuDienst = alle.find((h) => h.art === 'dienst_zu_lang' || h.art === 'ruhe_zu_kurz');
  const hinweise = [
    ...(zeile.isNichtUebernommen ? ['noch nicht übernommen'] : []),
    ...hinweisTexte(
      zeile,
      alle.filter((h) => h !== zuDienst),
      undefined,
      isPersonalFrei,
    ),
  ];
  return (
    <dl className="ll-einheit-angaben">
      <dt>Rückmeldung</dt>
      <dd>
        <Faellig
          {...rueckmeldungText(
            rueckmeldung,
            lage.fristen.get(zeile.einheitId!)?.faellig_at,
            lage.rueckmeldungen,
            lage.zeit,
          )}
        />
        {rueckmeldung?.letzte && <div>{zitatText(rueckmeldung.letzte)}</div>}
      </dd>
      <dt>Auftrag</dt>
      <dd>
        <Auftrag zeile={zeile} zustand={lage.auftraege} />
      </dd>
      {hinweise.length > 0 && (
        <>
          <dt>{hinweise.length === 1 ? 'Hinweis' : 'Hinweise'}</dt>
          <dd className="ll-akte-hinweise">
            {hinweise.map((hinweis) => (
              <div key={hinweis}>
                <Stand art="beachten">{hinweis}</Stand>
              </div>
            ))}
            {abhilfe}
          </dd>
        </>
      )}
      <dt>Dienst</dt>
      <dd>
        {zuDienst && (
          <div>
            <Stand art="beachten">{zuDienst.text}</Stand>
          </div>
        )}
        {dienstText(dienst, lage.zeit)}
      </dd>
    </dl>
  );
}
