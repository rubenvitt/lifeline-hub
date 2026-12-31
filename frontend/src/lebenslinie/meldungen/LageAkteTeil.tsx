import type { ReactNode } from 'react';
import { useAnzeigeKonventionen } from '../../anzeige/AnzeigeKonventionenContext';
import type { LageMeldung } from '../../api/types';
import { etbPfad, lagekartePfad, lagemeldungenPfad } from '../../routing/deeplinks';
import { Verweis } from '../bausteine';
import { AkteWert } from '../kraefte/AkteAngabe';
import { AkteTeil } from '../kraefte/AkteTeil';
import type { FolgenRecht } from './folgenRecht';

interface LageAkteTeilProps {
  einsatzId: number;
  meldungId: number;
  /** Fehlt, wo die Person die Lagemeldungen nicht lesen darf oder sie noch laden. */
  eintrag: LageMeldung | undefined;
  isOffen: FolgenRecht['isOffen'];
  /** In welcher Sicht: In der Lage steht der Text schon groß über diesem Teil. */
  isLage: boolean;
  /** Steht sonst groß darüber; gleich dem Text für die Lage stünde derselbe Satz zweimal da. */
  wortlaut?: string;
  /** Was sich daran tun lässt. */
  children?: ReactNode;
}

/** Wie die Meldung in der Lage steht: Text und Ort, ob sie eingearbeitet ist, und die Wege dorthin. */
export function LageAkteTeil({
  einsatzId,
  meldungId,
  eintrag,
  isOffen,
  isLage,
  wortlaut,
  children,
}: LageAkteTeilProps) {
  const { formatKoordinate } = useAnzeigeKonventionen();
  const { text, ort, lat, lon, etb_berichtigung_id: berichtigung } = eintrag ?? {};
  const punkt = lat != null && lon != null ? { lat, lon } : null;
  return (
    <AkteTeil titel="In der Lage">
      {!isLage && text && text !== wortlaut && <AkteWert name="Text für die Lage">{text}</AkteWert>}
      {isLage && wortlaut && wortlaut !== text && <AkteWert name="Wortlaut">{wortlaut}</AkteWert>}
      {ort && <AkteWert name="Ort">{ort}</AkteWert>}
      {punkt &&
        (isOffen('lagekarte') ? (
          <Verweis ziel={lagekartePfad(einsatzId, { zentrum: punkt })}>
            Punkt auf der Karte, {formatKoordinate(punkt.lat, punkt.lon)}
          </Verweis>
        ) : (
          <AkteWert name="Punkt">{formatKoordinate(punkt.lat, punkt.lon)}</AkteWert>
        ))}
      {eintrag?.is_neu && <p className="ll-akte-satz">Noch nicht eingearbeitet.</p>}
      {berichtigung != null && isOffen('etb') && (
        <Verweis ziel={etbPfad(einsatzId, { eintrag: berichtigung })}>
          Berichtigung im Tagebuch, Nr. {eintrag?.etb_berichtigung_lfd_nr}
        </Verweis>
      )}
      {!isLage && isOffen('lagemeldungen') && (
        <Verweis ziel={lagemeldungenPfad(einsatzId, { meldung: meldungId })}>
          unter Lagemeldungen zeigen
        </Verweis>
      )}
      {children}
    </AkteTeil>
  );
}
