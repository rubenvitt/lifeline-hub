import type { ReactNode } from 'react';
import type { AnzeigeKonventionen } from '../../anzeige/format';
import { inZone, uhrzeit, zeitKurz } from '../../anzeige/zeitDarstellung';
import { serverText } from '../../anzeige/serverText';
import { dokumentDownloadPfad } from '../../api/dokumente';
import { etbAnhangPfad } from '../../api/etb';
import {
  isBildMime,
  ORIGINAL_TEXT,
  originalDateiname,
  originalPfad,
  originalZugaenglicherName,
} from '../../api/anhangFassung';
import type { EtbEintragAnzeige } from '../../api/types';
import AnhangVorschau, { AnhangVorschauGruppe } from '../../components/AnhangVorschau';
import { AnhangVerweis } from '../../components/DownloadAnker';
import Fundstellen from '../../components/Fundstellen';
import Markdown from '../../components/Markdown';
import type { EtbDokument } from '../../etb/EtbDokumente';
import { verfasserText } from '../../etb/verfasser';
import { vermerkeVon, type VermerkKontext } from '../../etb/vermerke';
import { formatGroesse } from '../../karten/formatGroesse';
import { Verweis } from '../bausteine';
import { isGegliedert } from './etbPosten';
import './EtbEintragOffen.css';

export interface EtbEintragOffenProps {
  eintrag: EtbEintragAnzeige;
  einsatzId: number;
  konventionen: AnzeigeKonventionen;
  grundeintrag: VermerkKontext['grundeintrag'];
  dokumente?: readonly EtbDokument[];
  /** Darf Bilder samt Standort laden (`useDarfOriginalLaden`). */
  darfOriginal: boolean;
  /** Wonach gesucht wird: Die Suche trifft auch die Veranlassung, die nur hier steht. */
  begriff?: string;
  /** Was sich daraus machen lässt. */
  children?: ReactNode;
}

/** „um 1241“; an einem anderen Tag als das Geschehen mit dem Tag. */
function eingetragenAt(e: EtbEintragAnzeige, konventionen: AnzeigeKonventionen): string {
  const ereignis = inZone(e.ereigniszeit, konventionen);
  return ereignis.isSame(inZone(e.received_at, konventionen), 'day')
    ? `um ${uhrzeit(e.received_at, konventionen)}`
    : zeitKurz(e.received_at, konventionen, ereignis);
}

/** Was zu einem geöffneten Eintrag gehört: ein Dokument gegliedert, wer ihn schrieb, seine Dateien, wohin er führt. */
export function EtbEintragOffen({
  eintrag: e,
  einsatzId,
  konventionen,
  grundeintrag,
  dokumente,
  darfOriginal,
  begriff,
  children,
}: EtbEintragOffenProps) {
  const vermerke = vermerkeVon(e, { einsatzId, grundeintrag, konventionen, dokumente });
  const verweise = vermerke.filter((v) => v.pfad != null);
  const groessen = new Map([
    ...e.anhaenge.map((a) => [etbAnhangPfad(einsatzId, e.id, a.id), a.groesse] as const),
    ...(dokumente ?? []).map((d) => [dokumentDownloadPfad(einsatzId, d.id), d.groesse] as const),
  ]);
  const dateien = vermerke.flatMap((v) => (v.datei ? [{ ...v.datei, text: v.text }] : []));
  return (
    <div className="ll-etb-offen">
      {isGegliedert(e) && (
        <div className="ll-etb-dokument">
          {/* Unter dem Tag des Stroms (h2). */}
          <Markdown variante="kompakt" unterEbene={2} fundstellen={begriff}>
            {serverText(e.inhalt, e.zeitstellen, konventionen)}
          </Markdown>
        </div>
      )}
      <p>
        Eingetragen von {verfasserText(e, ', ')}, {eingetragenAt(e, konventionen)}
      </p>
      {e.veranlassung && (
        <p>
          Veranlassung: <Fundstellen text={e.veranlassung} begriff={begriff} />
        </p>
      )}
      {verweise.length > 0 && (
        <ul className="ll-etb-verweise">
          {verweise.map((v) => (
            <li key={v.schluessel}>
              <Verweis ziel={v.pfad!}>{v.text}</Verweis>
            </li>
          ))}
        </ul>
      )}
      {dateien.length > 0 && (
        <AnhangVorschauGruppe>
          <ul className="ll-etb-verweise">
            {dateien.map((d) => (
              <li key={d.href} className="ll-etb-datei">
                <AnhangVorschau href={d.href} mime={d.mime} dateiname={d.dateiname} />
                <AnhangVerweis
                  className="ll-verweis"
                  href={d.href}
                  download={d.dateiname}
                  aria-label={d.name}
                >
                  {d.text.replace(/^Anhang /, '')}, {formatGroesse(groessen.get(d.href) ?? 0)}
                </AnhangVerweis>
                {darfOriginal && isBildMime(d.mime) && (
                  <AnhangVerweis
                    className="ll-verweis"
                    href={originalPfad(d.href)}
                    download={originalDateiname(d.dateiname)}
                    aria-label={originalZugaenglicherName(`${d.dateiname}, Nr. ${e.lfd_nr}`)}
                  >
                    {ORIGINAL_TEXT}
                  </AnhangVerweis>
                )}
              </li>
            ))}
          </ul>
        </AnhangVorschauGruppe>
      )}
      {children}
    </div>
  );
}
