import type { EinsatzAnzeige, ModulFreigaben } from '../../api/types';
import { einsatzRechteGrund } from '../../components/nurAnsicht';
import { istKeyFreigegeben } from '../../einsatz/modulRegistry';
import { darfImEinsatzSchreiben, darfZielmodulSchreiben } from '../../einsatz/schreibrecht';
import { OHNE_VERBINDUNG_NICHT_AENDERBAR } from '../../offline/verbindung';

/** Was die Person an den Aufträgen tun darf. */
export interface AuftragRecht {
  darf: boolean;
  /** Der Satz, der in der Akte statt der Schritte dasteht. */
  sperre: string | null;
  /** Dasselbe kurz, an einer einzelnen Taste. */
  gesperrt?: string;
  /** Hängt am Recht in den Erinnerungen: Auch wer Aufträge nur liest, lässt sich erinnern. */
  darfErinnern: boolean;
}

export function buildAuftragRecht(
  /** Fehlt, solange er lädt: Dann ist nicht bekannt, was sie darf. */
  einsatz: EinsatzAnzeige | undefined,
  freigaben: ModulFreigaben | undefined,
  isOhneNetz: boolean,
  /** Ein gekoppeltes Gerät schreibt nicht in andere Module. */
  darfFremdeModule: boolean,
): AuftragRecht {
  if (!einsatz) return { darf: false, sperre: null, darfErinnern: false };
  const darf = darfImEinsatzSchreiben(einsatz, 'auftraege');
  return {
    darf,
    sperre: !darf
      ? `Nur lesen, ${einsatzRechteGrund(einsatz, 'auftraege')}.`
      : isOhneNetz
        ? `${OHNE_VERBINDUNG_NICHT_AENDERBAR}.`
        : null,
    gesperrt: isOhneNetz ? 'ohne Netz' : undefined,
    darfErinnern:
      darfFremdeModule &&
      darfZielmodulSchreiben(einsatz, 'erinnerungen', freigaben) &&
      istKeyFreigegeben('erinnerungen', freigaben),
  };
}
