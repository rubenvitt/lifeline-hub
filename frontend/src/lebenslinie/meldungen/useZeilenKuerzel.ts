import type { Meldung } from '../../api/types';
import { scheiterText, useAblehnungen } from '../bausteine';
import { useSchritte } from '../kraefte/SchritteContext';
import { meldungWeg } from '../kraefte/useRueckwege';
import { DRUCK } from './druck';
import type { Schritt } from './naechsterSchritt';
import { useKuerzel, type SchrittKuerzel } from './useKuerzel';
import type { MeldungSchritte } from './useMeldungSchritte';
import type { Ziel } from './ziel';

interface ZeilenKuerzelArgs {
  /** Die Meldung einer Zeile, wenn die Person an ihr etwas tun darf. */
  findMeldung: (ziel: Ziel) => Meldung | undefined;
  getSchritt: (m: Meldung) => Schritt;
  schritte: MeldungSchritte;
  adresseVon: (ziel: Ziel) => string;
  /** Öffnet die Akte, die das Kürzel ausführt. */
  onOeffnen: (ziel: Ziel, taste: SchrittKuerzel) => void;
  onSuche: () => boolean;
}

/**
 * Die Kürzel auf einer Zeile der Liste. G und E gelten gleich, die Zeile bleibt mit dem neuen Stand
 * stehen; A und L brauchen Angaben und gehen in der Akte weiter. Wartet jemand auf die Bestätigung,
 * führt jedes nur zu ihr.
 */
export function useZeilenKuerzel(
  liste: () => Element | null | undefined,
  { findMeldung, getSchritt, schritte, adresseVon, onOeffnen, onSuche }: ZeilenKuerzelArgs,
) {
  const { wege } = useSchritte();
  const { melde, merke, meldeGelungen } = useAblehnungen();

  const send = async (m: Meldung, ziel: Ziel, vorgang: 'lesen' | 'erledigen') => {
    const sachen = [meldungWeg(m.id)];
    if (sachen.some(wege.isBelegt)) return;
    try {
      await wege.track(sachen, () => schritte[vorgang === 'lesen' ? 'lies' : 'erledige'](m));
      meldeGelungen(sachen);
    } catch (e) {
      melde({
        text: scheiterText(`Nr. ${m.lfd_nr} ${DRUCK[vorgang].scheitert}`, e),
        ziel: adresseVon(ziel),
        vorgang,
        marke: merke(sachen),
      });
    }
  };

  useKuerzel(liste, (taste, wo) => {
    if (taste === '/') return onSuche();
    const li = wo.closest('.ll-zeilen-liste > li');
    const ziel = li?.querySelector('.ll-zeilen-zeile')?.id as Ziel | undefined;
    const m = ziel && findMeldung(ziel);
    if (!li || !m) return false;
    if (m.bestaetigung_pflicht && !m.ist_bestaetigt) {
      const bestaetigen = li.querySelector<HTMLElement>('.ll-zeilen-neben button');
      if (bestaetigen) bestaetigen.focus();
      else onOeffnen(ziel, taste);
      return true;
    }
    if (taste === 'a' || taste === 'l') {
      onOeffnen(ziel, taste);
      return true;
    }
    const vorgang = taste === 'g' ? 'lesen' : 'erledigen';
    const { fuss, mehr } = getSchritt(m);
    if (![...fuss, ...mehr].includes(vorgang)) return false;
    void send(m, ziel, vorgang);
    return true;
  });
}
