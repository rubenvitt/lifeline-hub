import type { AnzeigeKonventionen } from '../../anzeige/format';
import { zeitMitTagwort } from '../../anzeige/zeitDarstellung';
import type { EinsatzAnzeige, EtbEintragAnzeige } from '../../api/types';
import { aktuelleSpeicherKennung } from '../../auth/identitaet';
import { istSpiegel } from '../../einsatz/schreibrecht';
import { queueLaden } from '../../offline/queue';
import { serverJetzt } from '../../offline/serveruhr';

/** „Nr. 12 eingetragen, 1405“: So bestätigt jede Stelle einen angenommenen Eintrag. */
export const eingetragenText = (e: EtbEintragAnzeige, konventionen: AnzeigeKonventionen): string =>
  `Nr. ${e.lfd_nr} eingetragen, ${zeitMitTagwort(e.ereigniszeit, konventionen, serverJetzt())}`;

/** Ohne Nummer: Am Spiegel ist er beantragt, sonst liegt er noch in der Warteschlange. */
export async function ohneNummerText(
  einsatz: EinsatzAnzeige,
  benutzerId: number | null | undefined,
  kennung: string,
): Promise<string> {
  const isBeantragt =
    istSpiegel(einsatz) &&
    benutzerId != null &&
    !(await queueLaden(benutzerId, einsatz.id, aktuelleSpeicherKennung())).some(
      (a) => a.eintrag.client_id === kennung,
    );
  return isBeantragt ? 'Beantragt, noch ohne Nummer' : 'Vorgemerkt, noch nicht gesendet';
}
